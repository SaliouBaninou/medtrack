import type { Request, Response } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { and, count, desc, eq, ilike, or, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { account as authAccount, etablissement, hospitalAdmin, patient, psychologicalNote, psychologist, user } from "../db/schema.js";
import { sendAccountInvitationEmail } from "../resend/email.js";
import { auth } from "../lib/auth.js";
import type { AuthenticatedLocals } from "../middleware/authentication.js";
import { auditPatientRead, recordAudit } from "../services/audit.js";
import { loadDoctorProfile, loadPatientAccess } from "../services/patient-access.js";
import type { CreatePsychNoteInput, CreatePsychologistInput, PsychologistFilterInput, UpdatePsychologistInput } from "../zod-schema/psychologists.js";

/**
 * Psychologues (P2.3).
 * - L'administrateur d'établissement crée les comptes (invitation par e-mail), les modifie et les désactive.
 * - Le médecin traitant relie un patient à un psychologue actif de son établissement.
 * - Le suivi psychologique est rédigé par le psychologue relié seul ; le médecin traitant le lit sans pouvoir écrire.
 */

type Locals = Partial<AuthenticatedLocals>;
const isUniqueViolation = (error: unknown): boolean => {
  const candidate = error as { code?: unknown; cause?: unknown } | null;
  return candidate?.code === "23505" || (candidate?.cause ? isUniqueViolation(candidate.cause) : false);
};
const getAdminHospital = async (userId: string) => {
  const [profile] = await db.select({ etablissementId: hospitalAdmin.etablissementId }).from(hospitalAdmin).where(eq(hospitalAdmin.userId, userId)).limit(1);
  return profile ?? null;
};
const noHospital = { success: false, message: "Aucun établissement n'est associé à ce compte administrateur." };
const notManaged = { success: false, message: "Ce psychologue n'appartient pas à votre établissement ou n'existe pas." };
const patientNotFound = { success: false, message: "Patient introuvable ou non autorisé." };
const linkedPatients = sql<number>`(select count(*)::int from ${patient} where ${patient.psychologistId} = ${psychologist.id})`;

const sendInvitation = async (email: string, name: string, etablissementId: string) => {
  try {
    const [hospitalInfo] = await db.select({ name: etablissement.name }).from(etablissement).where(eq(etablissement.id, etablissementId)).limit(1);
    await sendAccountInvitationEmail({ to: email, name, roleLabel: "psychologue", etablissementName: hospitalInfo?.name ?? "votre établissement" });
    return true;
  } catch (error) {
    console.error("Erreur envoi invitation psychologue :", error);
    return false;
  }
};

const getManagedPsychologist = async (id: string, adminUserId: string) => {
  const hospital = await getAdminHospital(adminUserId);
  if (!hospital) return null;
  const [profile] = await db.select().from(psychologist).where(and(eq(psychologist.id, id), eq(psychologist.etablissementId, hospital.etablissementId))).limit(1);
  return profile ?? null;
};

/* ---------- Administration ---------- */

export const getPsychologists = async (_req: Request, res: Response<unknown, Locals & { validatedQuery?: PsychologistFilterInput }>) => {
  try {
    const hospital = await getAdminHospital(res.locals.user!.id);
    if (!hospital) return res.status(403).json(noHospital);
    const { page, limit, search } = res.locals.validatedQuery!;
    const filters = and(eq(psychologist.etablissementId, hospital.etablissementId), search ? or(ilike(user.name, `%${search}%`), ilike(user.email, `%${search}%`), ilike(psychologist.title, `%${search}%`)) : undefined);
    const [total] = await db.select({ total: count() }).from(psychologist).innerJoin(user, eq(psychologist.userId, user.id)).where(filters);
    const rows = await db.select({ psychologist, linkedPatients, user: { id: user.id, name: user.name, email: user.email } })
      .from(psychologist).innerJoin(user, eq(psychologist.userId, user.id)).where(filters)
      .orderBy(user.name).limit(limit).offset((page - 1) * limit);
    const totalItems = Number(total?.total ?? 0);
    return res.status(200).json({
      success: true,
      psychologists: rows.map((row) => ({ ...row.psychologist, linkedPatients: row.linkedPatients, user: row.user })),
      pagination: { currentPage: page, perPage: limit, totalItems, totalPages: Math.ceil(totalItems / limit) },
    });
  } catch (error) {
    console.error("Erreur liste des psychologues :", error);
    return res.status(500).json({ success: false, message: "Impossible de charger les psychologues." });
  }
};

/** Même règle que pour les stagiaires : un compte existant n'est rattaché que s'il n'a ni profil professionnel ni dossier patient. */
export const createPsychologist = async (req: Request<{}, {}, CreatePsychologistInput>, res: Response<unknown, Locals>) => {
  let createdUserId: string | null = null;
  try {
    const hospital = await getAdminHospital(res.locals.user!.id);
    if (!hospital) return res.status(403).json(noHospital);
    const { name, email } = req.body;
    const [existing] = await db.select({ id: user.id, role: user.role }).from(user).where(eq(user.email, email)).limit(1);
    if (existing) {
      if (![null, "patient", "psychologue"].includes(existing.role)) return res.status(409).json({ success: false, message: "Cette adresse appartient déjà à un compte professionnel." });
      const [patientProfile] = await db.select({ id: patient.id }).from(patient).where(eq(patient.userId, existing.id)).limit(1);
      if (patientProfile) return res.status(409).json({ success: false, message: "Cette adresse est celle d'un compte patient. Utilisez l'adresse professionnelle du psychologue." });
    } else {
      const created = await auth.api.createUser({ body: { email, name, role: "psychologue" } });
      createdUserId = created.user.id;
    }
    const userId = existing?.id ?? createdUserId!;
    const [profile] = await db.insert(psychologist).values({
      userId, etablissementId: hospital.etablissementId, title: req.body.title, department: req.body.department || null,
      phone: req.body.phone || null, status: req.body.status, previousRole: existing?.role ?? "patient",
    }).returning();
    if (!profile) throw new Error("La création du profil psychologue n'a retourné aucune ligne.");
    if (existing && existing.role !== "psychologue") {
      try {
        await auth.api.setRole({ body: { userId, role: "psychologue" }, headers: fromNodeHeaders(req.headers) });
      } catch (roleError) {
        await db.delete(psychologist).where(eq(psychologist.id, profile.id));
        throw roleError;
      }
    }
    const invitationSent = createdUserId ? await sendInvitation(email, name, hospital.etablissementId) : false;
    const message = createdUserId
      ? invitationSent ? `Compte créé. Une invitation a été envoyée à ${email}.` : "Compte créé, mais l'invitation n'a pas pu être envoyée : utilisez « Renvoyer l'invitation »."
      : "Le compte existant a été rattaché comme psychologue.";
    return res.status(201).json({ success: true, message, psychologist: profile, invitationSent });
  } catch (error) {
    if (createdUserId) await db.delete(user).where(eq(user.id, createdUserId)).catch(() => undefined);
    if (isUniqueViolation(error)) return res.status(409).json({ success: false, message: "Ce compte possède déjà un profil psychologue." });
    console.error("Erreur création psychologue :", error);
    return res.status(500).json({ success: false, message: "Une erreur est survenue lors de la création du psychologue." });
  }
};

export const updatePsychologist = async (req: Request<{ id: string }, {}, UpdatePsychologistInput>, res: Response<unknown, Locals>) => {
  try {
    const profile = await getManagedPsychologist(req.params.id, res.locals.user!.id);
    if (!profile) return res.status(404).json(notManaged);
    const [updated] = await db.update(psychologist).set({
      title: req.body.title, department: req.body.department || null, phone: req.body.phone || null, status: req.body.status, updated_at: new Date(),
    }).where(eq(psychologist.id, profile.id)).returning();
    return res.status(200).json({ success: true, message: "Profil psychologue modifié.", psychologist: updated });
  } catch (error) {
    console.error("Erreur modification psychologue :", error);
    return res.status(500).json({ success: false, message: "Impossible de modifier ce psychologue." });
  }
};

/** Désactivation : le psychologue perd l'accès et ses patients sont déliés (le médecin traitant pourra en relier un autre). Les notes restent. */
export const deactivatePsychologist = async (req: Request<{ id: string }>, res: Response<unknown, Locals>) => {
  try {
    const profile = await getManagedPsychologist(req.params.id, res.locals.user!.id);
    if (!profile) return res.status(404).json(notManaged);
    const now = new Date();
    await db.batch([
      db.update(patient).set({ psychologistId: null, updated_at: now }).where(eq(patient.psychologistId, profile.id)),
      db.update(psychologist).set({ status: "inactive", updated_at: now }).where(eq(psychologist.id, profile.id)),
    ]);
    return res.status(200).json({ success: true, message: "Psychologue désactivé : il n'a plus accès à aucun patient." });
  } catch (error) {
    console.error("Erreur désactivation psychologue :", error);
    return res.status(500).json({ success: false, message: "Impossible de désactiver ce psychologue." });
  }
};

export const resendPsychologistInvitation = async (req: Request<{ id: string }>, res: Response<unknown, Locals>) => {
  try {
    const profile = await getManagedPsychologist(req.params.id, res.locals.user!.id);
    if (!profile) return res.status(404).json(notManaged);
    const [account] = await db.select({ email: user.email, name: user.name }).from(user).where(eq(user.id, profile.userId)).limit(1);
    if (!account) return res.status(404).json(notManaged);
    const [credential] = await db.select({ id: authAccount.id }).from(authAccount).where(eq(authAccount.userId, profile.userId)).limit(1);
    if (credential) return res.status(409).json({ success: false, message: "Ce psychologue a déjà activé son compte. Il peut utiliser « Mot de passe oublié »." });
    const sent = await sendInvitation(account.email, account.name, profile.etablissementId);
    if (!sent) return res.status(502).json({ success: false, message: "L'e-mail d'invitation n'a pas pu être envoyé." });
    return res.status(200).json({ success: true, message: `Invitation renvoyée à ${account.email}.` });
  } catch (error) {
    console.error("Erreur renvoi invitation psychologue :", error);
    return res.status(500).json({ success: false, message: "Impossible de renvoyer l'invitation." });
  }
};

/* ---------- Médecin traitant : relier un patient ---------- */

/** Psychologues actifs de l'établissement du médecin, pour le choix dans le dossier. */
export const getAvailablePsychologists = async (_req: Request, res: Response<unknown, Locals>) => {
  try {
    const profile = await loadDoctorProfile(res.locals.user!.id);
    if (!profile || profile.status !== "active") return res.status(403).json({ success: false, message: "Un profil médecin actif est requis." });
    const rows = await db.select({ id: psychologist.id, title: psychologist.title, department: psychologist.department, name: user.name })
      .from(psychologist).innerJoin(user, eq(psychologist.userId, user.id))
      .where(and(eq(psychologist.etablissementId, profile.etablissementId), eq(psychologist.status, "active"))).orderBy(user.name);
    return res.status(200).json({ success: true, psychologists: rows });
  } catch (error) {
    console.error("Erreur liste des psychologues disponibles :", error);
    return res.status(500).json({ success: false, message: "Impossible de charger les psychologues." });
  }
};

/** Psychologue relié au patient : visible du médecin traitant, du psychologue lui-même et du patient (nom seulement). */
export const getPatientPsychologist = async (req: Request<{ patientId: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["patient", "doctor", "psychologist"]);
    if (!access.allowed) return res.status(404).json(patientNotFound);
    const [row] = await db.select({ id: psychologist.id, title: psychologist.title, name: user.name, status: psychologist.status })
      .from(patient).innerJoin(psychologist, eq(patient.psychologistId, psychologist.id)).innerJoin(user, eq(psychologist.userId, user.id))
      .where(eq(patient.id, access.patientId)).limit(1);
    return res.status(200).json({ success: true, psychologist: row ?? null });
  } catch (error) {
    console.error("Erreur lecture psychologue du patient :", error);
    return res.status(500).json({ success: false, message: "Impossible de charger le psychologue du patient." });
  }
};

export const setPatientPsychologist = async (req: Request<{ patientId: string }, {}, { psychologistId: string | null }>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor"]);
    if (!access.allowed || access.as !== "doctor") return res.status(404).json(patientNotFound);
    const { psychologistId } = req.body;
    if (psychologistId) {
      const [target] = await db.select({ id: psychologist.id }).from(psychologist)
        .where(and(eq(psychologist.id, psychologistId), eq(psychologist.etablissementId, access.etablissementId), eq(psychologist.status, "active"))).limit(1);
      if (!target) return res.status(400).json({ success: false, message: "Ce psychologue n'est pas actif dans votre établissement." });
    }
    await db.update(patient).set({ psychologistId, updated_at: new Date() }).where(eq(patient.id, access.patientId));
    await recordAudit({ actorUserId: res.locals.user!.id, actorRole: res.locals.user!.role ?? null, patientId: access.patientId, etablissementId: access.etablissementId, action: psychologistId ? "LINK" : "UNLINK", entityType: "PSYCHOLOGIST", entityId: psychologistId });
    return res.status(200).json({ success: true, message: psychologistId ? "Psychologue relié au patient." : "Lien avec le psychologue retiré." });
  } catch (error) {
    console.error("Erreur lien psychologue :", error);
    return res.status(500).json({ success: false, message: "Impossible de modifier le psychologue du patient." });
  }
};

/* ---------- Suivi psychologique : écrit par le psychologue relié, lu aussi par le médecin traitant ---------- */

const PSYCH_READ_ACCESS = ["doctor", "psychologist"] as const;

export const listPsychNotes = async (req: Request<{ patientId: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, PSYCH_READ_ACCESS);
    if (!access.allowed || access.as === "patient" || access.as === "intern") return res.status(404).json(patientNotFound);
    void auditPatientRead(access, res.locals.user, "PSYCHOLOGICAL_NOTES");
    const rows = await db.select({ note: psychologicalNote, authorName: user.name }).from(psychologicalNote)
      .innerJoin(user, eq(psychologicalNote.authorUserId, user.id))
      .where(and(eq(psychologicalNote.patientId, access.patientId), eq(psychologicalNote.etablissementId, access.etablissementId)))
      .orderBy(desc(psychologicalNote.sessionAt));
    return res.status(200).json({ success: true, notes: rows.map(({ note, authorName }) => ({ ...note, authorName })) });
  } catch (error) {
    console.error("Erreur lecture suivi psychologique :", error);
    return res.status(500).json({ success: false, message: "Impossible de charger le suivi psychologique." });
  }
};

export const createPsychNote = async (req: Request<{ patientId: string }, {}, CreatePsychNoteInput>, res: Response<unknown, Locals>) => {
  try {
    // Seul le psychologue relié rédige : le médecin traitant consulte le suivi mais ne peut pas y écrire.
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["psychologist"]);
    if (!access.allowed || access.as !== "psychologist") return res.status(404).json(patientNotFound);
    const body = req.body;
    const [note] = await db.insert(psychologicalNote).values({
      patientId: access.patientId, etablissementId: access.etablissementId, authorUserId: res.locals.user!.id,
      authorRole: "PSYCHOLOGIST", sessionAt: new Date(body.sessionAt), type: body.type,
      content: body.content, plan: body.plan || null, riskLevel: body.riskLevel ?? null, nextSessionOn: body.nextSessionOn ?? null,
    }).returning();
    await recordAudit({ actorUserId: res.locals.user!.id, actorRole: res.locals.user!.role ?? null, patientId: access.patientId, etablissementId: access.etablissementId, action: "CREATE", entityType: "PSYCHOLOGICAL_NOTE", entityId: note?.id ?? null });
    return res.status(201).json({ success: true, note });
  } catch (error) {
    console.error("Erreur création note psychologique :", error);
    return res.status(500).json({ success: false, message: "Impossible d'enregistrer la note." });
  }
};
