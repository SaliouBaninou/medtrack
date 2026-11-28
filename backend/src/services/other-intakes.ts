import { and, asc, eq, ilike, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { db } from "../db/index.js";
import { activeIngredient, alert, alertEvent, medication, patient, patientOtherIntake, prescription, prescriptionSafetyOverride } from "../db/schema.js";
import { buildSafetyReport, loadActiveIntakeInfos, loadAllergies, loadCurrentTreatmentMedicationIds, loadInteractions, loadMedInfos } from "./drug-safety.js";
import { leavesCare } from "./care-status.rules.js";
import {
  CATEGORY_SUBSTANCE_KINDS, intakeIdsOf, matchSubstance, planInteractionAlert,
  type ActiveInteractionAlert, type IntakeCategory,
} from "./other-intake.rules.js";

export * from "./other-intake.rules.js";

/**
 * Analyse permanente de ce que le patient prend en plus face à ses traitements en cours (et entre ces prises) :
 * interactions documentées, substance en double (surdosage), allergie connue.
 */
export const analyzePatientIntakes = async (patientId: string) => {
  const intakes = await loadActiveIntakeInfos(patientId);
  if (!intakes.length) return { findings: [], unrecognized: [] as string[], flagged: new Set<string>() };
  const current = await loadMedInfos(await loadCurrentTreatmentMedicationIds(patientId), false);
  const ingredientIds = [...new Set([...intakes, ...current].flatMap((med) => med.ingredients.map((ing) => ing.id)))];
  const report = buildSafetyReport({
    prescribed: intakes, current, unknownMedicationIds: [],
    interactions: await loadInteractions(ingredientIds, [...new Set([...intakes, ...current].flatMap((med) => med.classIds ?? []))]), allergies: await loadAllergies(patientId), contraindications: [],
  });
  return {
    findings: report.findings,
    // Saisies libres non reconnues : l'analyse ne peut rien en dire.
    unrecognized: report.medicationsWithoutIngredients,
    flagged: new Set(report.findings.flatMap((finding) => intakeIdsOf(finding.key))),
  };
};

/**
 * Réanalyse des traitements en cours entre eux (P4) : utile quand la base documentaire évolue (interaction ajoutée,
 * corrigée ou validée) ou qu'une allergie est déclarée après la prescription. Les alertes déjà justifiées par le
 * médecin à la prescription (dérogation enregistrée) ne sont pas répétées.
 */
export const analyzeCurrentTreatments = async (patientId: string) => {
  const current = await loadMedInfos(await loadCurrentTreatmentMedicationIds(patientId), false);
  if (current.length === 0) return [];
  const ingredientIds = [...new Set(current.flatMap((med) => med.ingredients.map((ing) => ing.id)))];
  const report = buildSafetyReport({
    prescribed: current, current: [], unknownMedicationIds: [],
    interactions: await loadInteractions(ingredientIds, [...new Set(current.flatMap((med) => med.classIds ?? []))]),
    allergies: await loadAllergies(patientId), contraindications: [],
  });
  const overrides = await db.select({ findings: prescriptionSafetyOverride.findings }).from(prescriptionSafetyOverride)
    .innerJoin(prescription, eq(prescriptionSafetyOverride.prescriptionId, prescription.id)).where(eq(prescription.patientId, patientId));
  const justified = new Set(overrides.flatMap((row) => ((row.findings as { key?: string }[] | null) ?? []).map((finding) => finding.key).filter(Boolean)));
  return report.findings.filter((finding) => (finding.kind === "INTERACTION" || finding.kind === "DUPLICATE" || finding.kind === "ALLERGY") && !justified.has(finding.key))
    .map((finding) => ({ ...finding, withCurrentTreatment: true }));
};

const RESOLVED_BY_SYSTEM = "AUTO_RESOLVED";

/** Crée, met à jour ou lève l'alerte « interaction » du patient. Réentrante, comme les alertes d'observance. */
export const evaluateInteractionAlert = async (patientId: string, now = new Date()) => {
  const [profile] = await db.select({ etablissementId: patient.etablissementId, anonymizedAt: patient.anonymizedAt, careStatus: patient.careStatus }).from(patient).where(eq(patient.id, patientId)).limit(1);
  // Patient sorti du suivi (transfert, arrêt, décès) : plus aucune alerte, ses alertes ouvertes ont été clôturées au changement de statut.
  if (!profile?.etablissementId || profile.anonymizedAt || leavesCare(profile.careStatus)) return { action: "NONE" as const };

  // Une seule alerte « interaction » : prises déclarées en plus et traitements en cours entre eux.
  const [{ findings: intakeFindings }, treatmentFindings] = await Promise.all([analyzePatientIntakes(patientId), analyzeCurrentTreatments(patientId)]);
  const findings = [...new Map([...intakeFindings, ...treatmentFindings].map((finding) => [finding.key, finding])).values()];
  const alerts = await db.select({ id: alert.id, status: alert.status, data: alert.data, resolvedByUserId: alert.resolvedByUserId })
    .from(alert).where(and(eq(alert.patientId, patientId), eq(alert.type, "INTERACTION")));
  const keysOf = (data: unknown) => ((data as { keys?: unknown } | null)?.keys as string[] | undefined) ?? [];
  const activeRow = alerts.find((row) => row.status !== "RESOLVED");
  const active: ActiveInteractionAlert | null = activeRow ? { id: activeRow.id, status: activeRow.status as "OPEN" | "ACKNOWLEDGED", keys: keysOf(activeRow.data) } : null;
  // Examinées = alertes clôturées par un médecin (une levée automatique ne vaut pas examen).
  const reviewedKeys = new Set(alerts.filter((row) => row.status === "RESOLVED" && row.resolvedByUserId).flatMap((row) => keysOf(row.data)));

  const plan = planInteractionAlert({ findings, active, reviewedKeys });
  if (plan.action === "CREATE") {
    const [row] = await db.insert(alert).values({ patientId, etablissementId: profile.etablissementId, type: "INTERACTION", ...plan.alert }).onConflictDoNothing().returning({ id: alert.id });
    if (row) await db.insert(alertEvent).values({ alertId: row.id, action: "CREATED", note: plan.alert.title });
  } else if (plan.action === "UPDATE") {
    const statements: BatchItem<"pg">[] = [
      db.update(alert).set({ ...plan.alert, ...(plan.reopen ? { status: "OPEN" as const } : {}), updatedAt: now }).where(eq(alert.id, plan.id)),
      db.insert(alertEvent).values({ alertId: plan.id, action: plan.reopen ? "REOPENED" : "UPDATED", note: plan.alert.title }),
    ];
    await db.batch(statements as [BatchItem<"pg">, ...BatchItem<"pg">[]]);
  } else if (plan.action === "RESOLVE") {
    await db.batch([
      db.update(alert).set({ status: "RESOLVED", resolvedAt: now, resolutionNote: plan.reason, updatedAt: now }).where(and(eq(alert.id, plan.id), ne(alert.status, "RESOLVED"))),
      db.insert(alertEvent).values({ alertId: plan.id, action: RESOLVED_BY_SYSTEM, note: plan.reason }),
    ]);
  }
  return plan;
};

/** Après une écriture : une erreur d'analyse ne doit pas faire échouer l'opération principale. */
export const evaluateInteractionAlertSafely = async (patientId: string) => {
  try {
    await evaluateInteractionAlert(patientId);
  } catch (error) {
    console.error(`Analyse des interactions impossible pour le patient ${patientId}.`, error);
  }
};

const substanceColumns = { id: activeIngredient.id, name: activeIngredient.normalizedName, synonyms: activeIngredient.synonyms };

/**
 * Rattache une prise à la base : la substance ou le médicament choisi dans les suggestions, sinon le nom saisi s'il correspond
 * exactement à une substance connue. Renvoie null si l'identifiant choisi n'existe pas.
 */
export const resolveIntakeSubstance = async (input: { category: IntakeCategory; name: string; ingredientId?: string | null | undefined; medicationId?: string | null | undefined }) => {
  if (input.medicationId) {
    const [row] = await db.select({ id: medication.id }).from(medication).where(eq(medication.id, input.medicationId)).limit(1);
    return row ? { ingredientId: null, medicationId: row.id } : null;
  }
  if (input.ingredientId) {
    const [row] = await db.select({ id: activeIngredient.id }).from(activeIngredient).where(eq(activeIngredient.id, input.ingredientId)).limit(1);
    return row ? { ingredientId: row.id, medicationId: null } : null;
  }
  const term = input.name.trim();
  const candidates = await db.select(substanceColumns).from(activeIngredient)
    .where(or(sql`unaccent(${activeIngredient.normalizedName}) ILIKE unaccent(${term})`, sql`EXISTS (SELECT 1 FROM unnest(${activeIngredient.synonyms}) s WHERE unaccent(s) ILIKE unaccent(${term}))`))
    .limit(10);
  const substance = matchSubstance(term, candidates);
  if (substance) return { ingredientId: substance.id, medicationId: null };
  if (input.category === "SELF_MEDICATION") {
    const [med] = await db.select({ id: medication.id }).from(medication)
      .where(and(eq(medication.status, "ACTIVE"), or(sql`unaccent(${medication.brandName}) ILIKE unaccent(${term})`, sql`unaccent(${medication.inn}) ILIKE unaccent(${term})`))).limit(1);
    if (med) return { ingredientId: null, medicationId: med.id };
  }
  return { ingredientId: null, medicationId: null };
};

export type IntakeSuggestion = { label: string; detail: string | null; ingredientId: string | null; medicationId: string | null };

/** Suggestions pendant la saisie : substances de la catégorie, et médicaments de la bibliothèque pour l'automédication. */
export const intakeSuggestions = async (category: IntakeCategory, query: string): Promise<IntakeSuggestion[]> => {
  const term = `%${query.trim()}%`;
  const kinds = CATEGORY_SUBSTANCE_KINDS[category];
  const results: IntakeSuggestion[] = [];
  if (category === "SELF_MEDICATION") {
    if (!query.trim()) return [];
    const meds = await db.select({ id: medication.id, name: medication.brandName, inn: medication.inn, dosage: medication.dosage }).from(medication)
      .where(and(eq(medication.status, "ACTIVE"), or(ilike(medication.brandName, term), sql`unaccent(${medication.brandName}) ILIKE unaccent(${term})`, sql`unaccent(${medication.inn}) ILIKE unaccent(${term})`)))
      .orderBy(asc(medication.brandName)).limit(15);
    results.push(...meds.map((med) => ({ label: med.name, detail: [med.inn, med.dosage].filter(Boolean).join(" · ") || null, ingredientId: null, medicationId: med.id })));
  }
  const substances = await db.select({ ...substanceColumns, description: activeIngredient.description }).from(activeIngredient)
    .where(and(
      inArray(activeIngredient.kind, kinds), ne(activeIngredient.status, "ARCHIVED"),
      query.trim() ? or(sql`unaccent(${activeIngredient.normalizedName}) ILIKE unaccent(${term})`, sql`EXISTS (SELECT 1 FROM unnest(${activeIngredient.synonyms}) s WHERE unaccent(s) ILIKE unaccent(${term}))`) : undefined,
    ))
    .orderBy(asc(activeIngredient.normalizedName)).limit(category === "SELF_MEDICATION" ? 5 : 30);
  results.push(...substances.map((substance) => ({
    label: substance.name.charAt(0).toUpperCase() + substance.name.slice(1),
    detail: substance.synonyms.slice(0, 3).join(", ") || substance.description,
    ingredientId: substance.id, medicationId: null,
  })));
  return results;
};

/** Réanalyse tous les patients qui déclarent une prise en cours : après l'ajout d'une interaction à la base. */
/**
 * Après un changement de la base documentaire : réanalyse de tous les patients concernés, ceux qui déclarent une prise
 * en plus ET ceux qui ont un traitement en cours (P4 : une interaction validée entre deux médicaments déjà prescrits alerte le médecin).
 */
export const reevaluateAllIntakeAlerts = async () => {
  const [withIntakes, withTreatments] = await Promise.all([
    db.selectDistinct({ patientId: patientOtherIntake.patientId }).from(patientOtherIntake).where(isNull(patientOtherIntake.stoppedOn)),
    db.selectDistinct({ patientId: prescription.patientId }).from(prescription).where(inArray(prescription.status, ["ACTIVE", "PAUSED"])),
  ]);
  const ids = [...new Set([...withIntakes, ...withTreatments].map((row) => row.patientId))];
  for (const id of ids) await evaluateInteractionAlertSafely(id);
  return ids.length;
};
