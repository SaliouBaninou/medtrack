import { normalizeText } from "../utils/text.js";

/**
 * Contrôle de sécurité à la prescription (F38 v1.1), sans accès base.
 * Reçoit les données déjà chargées et produit la liste des alertes à montrer au médecin.
 */

export type Source = { name: string; publisher: string | null; reference: string | null };
export type MedInfo = { id: string; name: string; ingredients: { id: string; name: string; synonyms: string[] }[] };

export type InteractionRow = {
  id: string;
  ingredientAId: string;
  ingredientBId: string;
  severity: string;
  description: string;
  clinicalConsequence: string | null;
  recommendation: string | null;
  status: string;
  source: Source | null;
};

export type AllergyRow = { id: string; substance: string; allergyType: string; status: string };

export type ContraindicationRow = {
  id: string;
  medicationId: string | null;
  ingredientId: string | null;
  category: string;
  description: string;
  status: string;
  source: Source | null;
};

export type FindingKind = "INTERACTION" | "DUPLICATE" | "ALLERGY" | "CONTRAINDICATION";

export type SafetyFinding = {
  /** Identifiant stable : le médecin acquitte chaque alerte par sa clé. */
  key: string;
  kind: FindingKind;
  severity: string;
  /** L'alerte implique un traitement déjà en cours du patient (et pas seulement la nouvelle ordonnance). */
  withCurrentTreatment: boolean;
  medications: string[];
  substances: string[];
  description: string;
  recommendation: string | null;
  /** Statut de revue de l'information documentaire : une donnée PENDING_REVIEW est affichée comme telle. */
  reviewStatus: string;
  source: Source | null;
  requiresJustification: boolean;
};

export type SafetyReport = {
  findings: SafetyFinding[];
  requiresJustification: boolean;
  unknownMedicationIds: string[];
  medicationsWithoutIngredients: string[];
  analysisComplete: boolean;
  disclaimer: string;
};

/** Gravités d'interaction qui imposent une justification du médecin (les autres sont affichées pour information). */
export const BLOCKING_INTERACTION_SEVERITIES = new Set(["CONTRAINDICATED", "NOT_RECOMMENDED"]);
/** Types d'allergie confrontés aux médicaments : une allergie alimentaire ou environnementale n'est pas comparée aux substances. */
const DRUG_ALLERGY_TYPES = new Set(["MEDICATION", "INTOLERANCE", "OTHER"]);
const MIN_MATCH_LENGTH = 4;

const SEVERITY_ORDER = ["CONTRAINDICATED", "ALLERGY", "NOT_RECOMMENDED", "DUPLICATE", "PRECAUTION", "CONSIDER", "INSUFFICIENT_DATA", "CHECK"];
const rank = (severity: string) => { const index = SEVERITY_ORDER.indexOf(severity); return index === -1 ? SEVERITY_ORDER.length : index; };

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Une allergie déclarée (texte libre) correspond à une substance si l'un des deux noms contient l'autre. */
export const allergyMatches = (substance: string, candidate: string) => {
  const a = normalizeText(substance);
  const b = normalizeText(candidate);
  if (a.length < MIN_MATCH_LENGTH || b.length < MIN_MATCH_LENGTH) return a === b && a.length > 0;
  return a.includes(b) || b.includes(a);
};

export const buildSafetyReport = (input: {
  prescribed: MedInfo[];
  current: MedInfo[];
  unknownMedicationIds: string[];
  interactions: InteractionRow[];
  allergies: AllergyRow[];
  contraindications: ContraindicationRow[];
}): SafetyReport => {
  const findings: SafetyFinding[] = [];
  const interactionByPair = new Map(input.interactions.map((row) => [pairKey(row.ingredientAId, row.ingredientBId), row]));
  const ingredientName = new Map([...input.prescribed, ...input.current].flatMap((med) => med.ingredients.map((ing) => [ing.id, ing.name] as const)));

  // Paires à examiner : nouvelle ordonnance entre elle, puis nouvelle ordonnance × traitements en cours.
  const pairs: { a: MedInfo; b: MedInfo; withCurrent: boolean }[] = [];
  input.prescribed.forEach((a, i) => input.prescribed.slice(i + 1).forEach((b) => pairs.push({ a, b, withCurrent: false })));
  input.prescribed.forEach((a) => input.current.forEach((b) => pairs.push({ a, b, withCurrent: true })));

  for (const { a, b, withCurrent } of pairs) {
    const meds = [a.name, b.name];
    const medKey = pairKey(a.id, b.id);
    if (a.id === b.id) {
      findings.push({
        key: `DUPLICATE:${medKey}:same`, kind: "DUPLICATE", severity: "DUPLICATE", withCurrentTreatment: withCurrent,
        medications: [a.name], substances: a.ingredients.map((ing) => ing.name),
        description: withCurrent ? `${a.name} figure déjà dans un traitement en cours du patient.` : `${a.name} apparaît deux fois dans l'ordonnance.`,
        recommendation: "Vérifier qu'il ne s'agit pas d'un doublon de prescription.", reviewStatus: "SYSTEM", source: null, requiresJustification: true,
      });
      continue;
    }
    for (const ia of a.ingredients) {
      for (const ib of b.ingredients) {
        if (ia.id === ib.id) {
          findings.push({
            key: `DUPLICATE:${medKey}:${ia.id}`, kind: "DUPLICATE", severity: "DUPLICATE", withCurrentTreatment: withCurrent,
            medications: meds, substances: [ia.name],
            description: `${a.name} et ${b.name} contiennent tous deux ${ia.name} : risque de surdosage.`,
            recommendation: "Vérifier la dose totale de la substance ou retirer l'un des deux médicaments.", reviewStatus: "SYSTEM", source: null, requiresJustification: true,
          });
          continue;
        }
        const row = interactionByPair.get(pairKey(ia.id, ib.id));
        if (!row) continue;
        findings.push({
          key: `INTERACTION:${row.id}:${medKey}`, kind: "INTERACTION", severity: row.severity, withCurrentTreatment: withCurrent,
          medications: meds, substances: [ingredientName.get(row.ingredientAId) ?? ia.name, ingredientName.get(row.ingredientBId) ?? ib.name],
          description: [row.description, row.clinicalConsequence].filter(Boolean).join(" "),
          recommendation: row.recommendation, reviewStatus: row.status, source: row.source,
          requiresJustification: BLOCKING_INTERACTION_SEVERITIES.has(row.severity),
        });
      }
    }
  }

  // Allergies connues du patient, sauf celles écartées par le médecin.
  for (const allergy of input.allergies) {
    if (allergy.status === "REFUTED" || !DRUG_ALLERGY_TYPES.has(allergy.allergyType)) continue;
    for (const med of input.prescribed) {
      const matched = [med.name, ...med.ingredients.flatMap((ing) => [ing.name, ...ing.synonyms])].find((candidate) => allergyMatches(allergy.substance, candidate));
      if (!matched) continue;
      findings.push({
        key: `ALLERGY:${allergy.id}:${med.id}`, kind: "ALLERGY", severity: "ALLERGY", withCurrentTreatment: false,
        medications: [med.name], substances: [matched],
        description: `Allergie ${allergy.status === "CONFIRMED" ? "confirmée" : "signalée"} du patient : « ${allergy.substance} ».`,
        recommendation: "Vérifier l'allergie avant de prescrire ce médicament.", reviewStatus: allergy.status, source: null, requiresJustification: true,
      });
    }
  }

  // Contre-indications documentées : affichées pour vérification, le système ne peut pas les confronter à l'état du patient.
  for (const row of input.contraindications) {
    for (const med of input.prescribed) {
      const concerns = row.medicationId === med.id || med.ingredients.some((ing) => ing.id === row.ingredientId);
      if (!concerns) continue;
      findings.push({
        key: `CONTRAINDICATION:${row.id}:${med.id}`, kind: "CONTRAINDICATION", severity: "CHECK", withCurrentTreatment: false,
        medications: [med.name], substances: row.ingredientId ? [ingredientName.get(row.ingredientId) ?? ""].filter(Boolean) : [],
        description: `${row.category} : ${row.description}`, recommendation: null, reviewStatus: row.status, source: row.source, requiresJustification: false,
      });
    }
  }

  // Un médicament présent deux fois dans l'ordonnance produirait deux fois la même alerte.
  const unique = [...new Map(findings.map((finding) => [finding.key, finding])).values()];
  unique.sort((x, y) => rank(x.severity) - rank(y.severity));
  const medicationsWithoutIngredients = [...new Set(input.prescribed.filter((med) => med.ingredients.length === 0).map((med) => med.name))];
  const requiresJustification = unique.some((finding) => finding.requiresJustification);
  return {
    findings: unique,
    requiresJustification,
    unknownMedicationIds: input.unknownMedicationIds,
    medicationsWithoutIngredients,
    analysisComplete: input.unknownMedicationIds.length === 0 && medicationsWithoutIngredients.length === 0,
    disclaimer: findings.length === 0
      ? "Aucune alerte dans la base consultée. Cela ne garantit pas l'absence d'interaction ; l'outil ne remplace pas le jugement clinique."
      : "Analyse limitée aux informations présentes dans la base ; elle n'est pas exhaustive et ne remplace pas le jugement clinique.",
  };
};

export type OverrideDecision =
  | { ok: true; overrideToRecord: { justification: string; findings: SafetyFinding[] } | null }
  | { ok: false; missingKeys: string[]; message: string };

/** Le médecin peut passer outre une alerte bloquante, à condition de toutes les acquitter et de justifier sa décision. */
export const evaluateOverride = (report: SafetyReport, override?: { justification: string; acknowledgedKeys: string[] }): OverrideDecision => {
  const blocking = report.findings.filter((finding) => finding.requiresJustification);
  if (blocking.length === 0) return { ok: true, overrideToRecord: null };
  const acknowledged = new Set(override?.acknowledgedKeys ?? []);
  const missingKeys = blocking.map((finding) => finding.key).filter((key) => !acknowledged.has(key));
  if (!override || missingKeys.length > 0) {
    return { ok: false, missingKeys, message: "Des alertes de sécurité doivent être examinées et justifiées avant d'enregistrer l'ordonnance." };
  }
  return { ok: true, overrideToRecord: { justification: override.justification, findings: blocking } };
};
