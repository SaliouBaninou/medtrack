import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "../db/index.js";
import { activeIngredient, medication, patient, patientOtherIntake, user } from "../db/schema.js";
import type { AuthenticatedLocals } from "../middleware/authentication.js";
import { auditPatientRead } from "../services/audit.js";
import { analyzePatientIntakes, evaluateInteractionAlertSafely, intakeSuggestions, resolveIntakeSubstance } from "../services/other-intakes.js";
import { loadPatientAccess } from "../services/patient-access.js";
import type { IntakeInput, IntakeUpdateInput } from "../zod-schema/other-intakes.js";

type Locals = Partial<AuthenticatedLocals> & { validatedQuery?: Record<string, unknown> };
const notFound = { success: false, message: "Patient introuvable ou non suivi par vous." };
const fail = (res: Response, message: string, error: unknown) => {
  console.error(message, error);
  return res.status(500).json({ success: false, message });
};
const declarer = alias(user, "declarer");

const PATIENT_ATTENTION = "Parlez-en à votre médecin, sans arrêter votre traitement de vous-même : il a été prévenu.";

/** Ce que le patient prend en plus, avec l'analyse des interactions. Le patient voit seulement quelles prises sont à signaler. */
export const listOtherIntakes = async (req: Request<{ patientId: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["patient", "doctor", "intern", "psychologist"]);
    if (!access.allowed) return res.status(404).json(notFound);
    void auditPatientRead(access, res.locals.user, "OTHER_INTAKES");
    const rows = await db.select({
      intake: patientOtherIntake, substance: activeIngredient.normalizedName, medicationName: medication.brandName,
      declaredBy: declarer.name, declaredByRole: declarer.role,
    }).from(patientOtherIntake)
      .leftJoin(activeIngredient, eq(patientOtherIntake.ingredientId, activeIngredient.id))
      .leftJoin(medication, eq(patientOtherIntake.medicationId, medication.id))
      .innerJoin(declarer, eq(patientOtherIntake.declaredByUserId, declarer.id))
      .where(and(eq(patientOtherIntake.patientId, access.patientId), access.etablissementFilter ? eq(patientOtherIntake.etablissementId, access.etablissementFilter) : undefined))
      .orderBy(desc(patientOtherIntake.createdAt)).limit(200);
    const analysis = await analyzePatientIntakes(access.patientId);
    const intakes = rows.map(({ intake, substance, medicationName, declaredBy, declaredByRole }) => ({
      ...intake,
      recognizedAs: medicationName ?? substance ?? null,
      declaredBy, declaredByPatient: declaredByRole === "patient",
      attention: !intake.stoppedOn && analysis.flagged.has(intake.id),
    }));
    const isPatient = access.as === "patient";
    return res.status(200).json({
      success: true,
      intakes,
      analysis: isPatient
        ? { attention: analysis.flagged.size > 0, message: analysis.flagged.size ? PATIENT_ATTENTION : null }
        : {
          findings: analysis.findings,
          unrecognized: analysis.unrecognized,
          disclaimer: "Analyse limitée aux substances et interactions présentes dans la base ; une prise non reconnue n'est pas analysée. Elle ne remplace pas le jugement clinique.",
        },
    });
  } catch (error) {
    return fail(res, "Impossible de charger les prises déclarées.", error);
  }
};

/** Déclaration par le patient (ou par son médecin en consultation), suivie de l'analyse des interactions. */
export const createOtherIntake = async (req: Request<{ patientId: string }, {}, IntakeInput>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["patient", "doctor"]);
    if (!access.allowed) return res.status(404).json(notFound);
    if (!access.etablissementId) return res.status(409).json({ success: false, message: "Associez d'abord votre compte à votre médecin." });
    const [target] = await db.select({ anonymizedAt: patient.anonymizedAt }).from(patient).where(eq(patient.id, access.patientId)).limit(1);
    if (target?.anonymizedAt) return res.status(409).json({ success: false, code: "PATIENT_ACCOUNT_DELETED", message: "Ce compte patient a été supprimé." });

    const body = req.body;
    const link = await resolveIntakeSubstance(body);
    if (!link) return res.status(400).json({ success: false, message: "La substance ou le médicament choisi est introuvable." });
    const id = randomUUID();
    await db.insert(patientOtherIntake).values({
      id, patientId: access.patientId, etablissementId: access.etablissementId, category: body.category, name: body.name,
      ...link, frequency: body.frequency, details: body.details || null, startedOn: body.startedOn ?? null, declaredByUserId: res.locals.user!.id,
    });
    await evaluateInteractionAlertSafely(access.patientId);
    const analysis = await analyzePatientIntakes(access.patientId);
    const attention = analysis.flagged.has(id);
    return res.status(201).json({
      success: true, intakeId: id, recognized: Boolean(link.ingredientId || link.medicationId), attention,
      message: attention ? `Déclaration enregistrée. ${PATIENT_ATTENTION}` : "Déclaration enregistrée.",
    });
  } catch (error) {
    return fail(res, "Impossible d'enregistrer la déclaration.", error);
  }
};

/** Modifier la fréquence ou la précision, ou indiquer que la prise est arrêtée (l'historique est conservé). */
export const updateOtherIntake = async (req: Request<{ patientId: string; intakeId: string }, {}, IntakeUpdateInput>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["patient", "doctor"]);
    if (!access.allowed) return res.status(404).json(notFound);
    const [intake] = await db.select().from(patientOtherIntake)
      .where(and(eq(patientOtherIntake.id, req.params.intakeId), eq(patientOtherIntake.patientId, access.patientId),
        access.etablissementFilter ? eq(patientOtherIntake.etablissementId, access.etablissementFilter) : undefined)).limit(1);
    if (!intake) return res.status(404).json({ success: false, message: "Déclaration introuvable." });
    if (intake.stoppedOn) return res.status(409).json({ success: false, message: "Cette prise est déjà indiquée comme arrêtée." });
    const body = req.body;
    if (!body.frequency && body.details === undefined && !body.stopped) return res.status(400).json({ success: false, message: "Rien à modifier." });
    await db.update(patientOtherIntake).set({
      ...(body.frequency ? { frequency: body.frequency } : {}),
      ...(body.details !== undefined ? { details: body.details || null } : {}),
      ...(body.stopped ? { stoppedOn: new Date().toISOString().slice(0, 10) } : {}),
      updatedAt: new Date(),
    }).where(eq(patientOtherIntake.id, intake.id));
    await evaluateInteractionAlertSafely(access.patientId);
    return res.status(200).json({ success: true, message: body.stopped ? "Prise indiquée comme arrêtée." : "Déclaration modifiée." });
  } catch (error) {
    return fail(res, "Impossible de modifier la déclaration.", error);
  }
};

export const getIntakeSuggestions = async (_req: Request, res: Response<unknown, Locals>) => {
  try {
    const query = res.locals.validatedQuery as { category: IntakeInput["category"]; q: string };
    return res.status(200).json({ success: true, suggestions: await intakeSuggestions(query.category, query.q) });
  } catch (error) {
    return fail(res, "Impossible de charger les suggestions.", error);
  }
};
