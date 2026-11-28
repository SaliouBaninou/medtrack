/**
 * Infections et affections opportunistes (P2.6), sans accès base.
 * Le médecin pose le diagnostic et décide du stade OMS : le système vérifie la cohérence des dates et signale,
 * sans bloquer, une affection évocatrice d'un stade plus avancé que celui enregistré.
 */

/**
 * Affections courantes chez les personnes vivant avec le VIH, avec le stade clinique OMS (classification 2007)
 * qu'elles évoquent. Le stade n'est qu'une indication : il n'est jamais enregistré automatiquement.
 */
export const OI_CONDITIONS = {
  TUBERCULOSIS_PULMONARY: 3,
  TUBERCULOSIS_EXTRAPULMONARY: 4,
  PNEUMOCYSTIS_PNEUMONIA: 4,
  SEVERE_BACTERIAL_PNEUMONIA: 3,
  CRYPTOCOCCOSIS: 4,
  CEREBRAL_TOXOPLASMOSIS: 4,
  ORAL_CANDIDIASIS: 3,
  OESOPHAGEAL_CANDIDIASIS: 4,
  ORAL_HAIRY_LEUKOPLAKIA: 3,
  HERPES_ZOSTER: 2,
  CHRONIC_HERPES_SIMPLEX: 4,
  KAPOSI_SARCOMA: 4,
  CMV_DISEASE: 4,
  CHRONIC_CRYPTOSPORIDIOSIS: 4,
  DISSEMINATED_NTM: 4,
  PML: 4,
  HIV_WASTING_SYNDROME: 4,
  OTHER: null,
} as const satisfies Record<string, number | null>;

export type OiCondition = keyof typeof OI_CONDITIONS;
export const OI_CONDITION_CODES = Object.keys(OI_CONDITIONS) as [OiCondition, ...OiCondition[]];
export const OI_CERTAINTIES = ["SUSPECTED", "CONFIRMED"] as const;
/** ACTIVE : en cours ; RESOLVED : guérie ou traitement terminé ; RULED_OUT : suspicion écartée. */
export const OI_STATUSES = ["ACTIVE", "RESOLVED", "RULED_OUT"] as const;

export type InfectionFacts = {
  condition: OiCondition;
  otherName: string | null;
  certainty: (typeof OI_CERTAINTIES)[number];
  status: (typeof OI_STATUSES)[number];
  onsetOn: string | null;
  diagnosedOn: string;
  endedOn: string | null;
  treatmentStartedOn: string | null;
  treatmentEndedOn: string | null;
};

/** Erreurs bloquantes de saisie : dates futures, avant la naissance, ou dans le mauvais ordre. */
export const validateInfection = (input: InfectionFacts, today: string, dateOfBirth: string | null): string | null => {
  if (input.condition === "OTHER" && !input.otherName?.trim()) return "Précisez le nom de l'affection.";
  if (input.status === "RULED_OUT" && input.certainty === "CONFIRMED") return "Une affection confirmée ne peut pas être écartée : modifiez d'abord la certitude.";
  if (input.status !== "ACTIVE" && !input.endedOn) return input.status === "RESOLVED" ? "Indiquez la date de résolution." : "Indiquez la date à laquelle la suspicion a été écartée.";
  if (input.status === "ACTIVE" && input.endedOn) return "Une affection en cours n'a pas de date de fin.";
  const dates: [string | null, string][] = [
    [input.onsetOn, "Le début des symptômes"], [input.diagnosedOn, "La date du diagnostic"], [input.endedOn, "La date de fin"],
    [input.treatmentStartedOn, "Le début du traitement"], [input.treatmentEndedOn, "La fin du traitement"],
  ];
  for (const [value, label] of dates) {
    if (value && value > today) return `${label} ne peut pas être dans le futur.`;
    if (value && dateOfBirth && value < dateOfBirth) return `${label} est antérieur(e) à la naissance du patient.`;
  }
  if (input.onsetOn && input.onsetOn > input.diagnosedOn) return "Le début des symptômes ne peut pas suivre le diagnostic.";
  if (input.endedOn && input.endedOn < input.diagnosedOn) return "La date de fin ne peut pas précéder le diagnostic.";
  if (input.treatmentEndedOn && !input.treatmentStartedOn) return "Indiquez le début du traitement avant sa fin.";
  if (input.treatmentStartedOn && input.treatmentEndedOn && input.treatmentEndedOn < input.treatmentStartedOn) return "La fin du traitement ne peut pas précéder son début.";
  return null;
};

export type InfectionRecord = InfectionFacts & { id: string; retractedAt: Date | string | null };
export type InfectionWarning = { code: "STAGE_NOT_UPDATED" | "SUSPECTED_TOO_LONG" | "ACTIVE_WITHOUT_TREATMENT"; infectionId: string | null; message: string };

const SUSPICION_REVIEW_DAYS = 30;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Stade OMS évoqué par les affections retenues (non écartées, non retirées). */
export const evocativeStage = (infections: readonly InfectionRecord[]): number | null => {
  const stages = infections.filter((item) => !item.retractedAt && item.status !== "RULED_OUT").map((item) => OI_CONDITIONS[item.condition]).filter((stage): stage is NonNullable<typeof stage> => stage !== null);
  return stages.length ? Math.max(...stages) : null;
};

/** Avertissements non bloquants affichés au médecin (jamais au patient). */
export const infectionWarnings = (infections: readonly InfectionRecord[], highestRecordedStage: number | null, today: string): InfectionWarning[] => {
  const warnings: InfectionWarning[] = [];
  const stage = evocativeStage(infections);
  if (stage !== null && (highestRecordedStage === null || stage > highestRecordedStage)) {
    warnings.push({ code: "STAGE_NOT_UPDATED", infectionId: null, message: `Une affection enregistrée évoque le stade clinique OMS ${stage}, ${highestRecordedStage === null ? "mais aucun stade n'est évalué" : `plus avancé que le stade ${highestRecordedStage} enregistré`} : réévaluez le stade dans l'onglet « Diagnostic VIH ».` });
  }
  for (const item of infections) {
    if (item.retractedAt || item.status !== "ACTIVE") continue;
    if (item.certainty === "SUSPECTED" && daysBetween(item.diagnosedOn, today) > SUSPICION_REVIEW_DAYS) {
      warnings.push({ code: "SUSPECTED_TOO_LONG", infectionId: item.id, message: `Suspicion en cours depuis plus de ${SUSPICION_REVIEW_DAYS} jours : à confirmer ou à écarter.` });
    }
    if (item.certainty === "CONFIRMED" && !item.treatmentStartedOn) {
      warnings.push({ code: "ACTIVE_WITHOUT_TREATMENT", infectionId: item.id, message: "Affection confirmée en cours sans début de traitement renseigné." });
    }
  }
  return warnings;
};
