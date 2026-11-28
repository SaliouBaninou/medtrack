/**
 * Diagnostic VIH structuré (P2.5), sans accès base.
 * Le système ne décide pas du diagnostic : il vérifie la cohérence des dates et signale, sans bloquer,
 * une confirmation qui ne s'appuie pas sur plusieurs tests positifs enregistrés (l'algorithme national fait foi).
 */

export type DiagnosisFacts = { status: "PRESUMPTIVE" | "CONFIRMED"; diagnosedOn: string; confirmedOn: string | null; careEntryOn: string | null };
export type TestFact = { testType: string; result: "POSITIVE" | "NEGATIVE" | "INDETERMINATE"; performedOn: string; retractedAt: Date | string | null };
export type StageFact = { stage: number; assessedOn: string; retractedAt: Date | string | null };

/** Erreurs bloquantes de saisie (dates incohérentes ou dans le futur). */
export const validateDiagnosis = (input: DiagnosisFacts, today: string, dateOfBirth: string | null): string | null => {
  if (input.diagnosedOn > today) return "La date du diagnostic ne peut pas être dans le futur.";
  if (dateOfBirth && input.diagnosedOn < dateOfBirth) return "La date du diagnostic est antérieure à la naissance du patient.";
  if (input.status === "CONFIRMED" && !input.confirmedOn) return "Indiquez la date de confirmation du diagnostic.";
  if (input.confirmedOn && input.confirmedOn > today) return "La date de confirmation ne peut pas être dans le futur.";
  if (input.confirmedOn && input.confirmedOn < input.diagnosedOn) return "La confirmation ne peut pas précéder le premier test positif.";
  if (input.careEntryOn && input.careEntryOn > today) return "La date d'entrée dans les soins ne peut pas être dans le futur.";
  if (input.careEntryOn && dateOfBirth && input.careEntryOn < dateOfBirth) return "La date d'entrée dans les soins est antérieure à la naissance du patient.";
  return null;
};

export type DiagnosisWarning = { code: "CONFIRMED_WITHOUT_TESTS" | "CONFIRMED_SINGLE_POSITIVE" | "NEGATIVE_AFTER_POSITIVE" | "INDETERMINATE_PENDING"; message: string };

/** Avertissements non bloquants affichés au médecin à côté de la fiche. */
export const diagnosisWarnings = (diagnosis: DiagnosisFacts | null, tests: readonly TestFact[]): DiagnosisWarning[] => {
  const valid = tests.filter((test) => !test.retractedAt).sort((a, b) => a.performedOn.localeCompare(b.performedOn));
  const positives = valid.filter((test) => test.result === "POSITIVE");
  const warnings: DiagnosisWarning[] = [];
  if (diagnosis?.status === "CONFIRMED") {
    if (positives.length === 0) warnings.push({ code: "CONFIRMED_WITHOUT_TESTS", message: "Diagnostic confirmé sans test positif enregistré : ajoutez les tests qui l'établissent." });
    else if (positives.length === 1) warnings.push({ code: "CONFIRMED_SINGLE_POSITIVE", message: "Un seul test positif enregistré : la confirmation repose habituellement sur plusieurs tests selon l'algorithme national." });
  }
  const firstPositive = positives[0];
  if (firstPositive && valid.some((test) => test.result === "NEGATIVE" && test.performedOn > firstPositive.performedOn)) {
    warnings.push({ code: "NEGATIVE_AFTER_POSITIVE", message: "Un test négatif suit un test positif : résultat discordant à vérifier." });
  }
  const last = valid.at(-1);
  if (last?.result === "INDETERMINATE" && diagnosis?.status !== "CONFIRMED") {
    warnings.push({ code: "INDETERMINATE_PENDING", message: "Dernier test indéterminé : un test de contrôle est à prévoir." });
  }
  return warnings;
};

/** Stade OMS actuel (dernière évaluation) et stade le plus avancé jamais évalué. Les évaluations retirées ne comptent pas. */
export const stageSummary = (stages: readonly StageFact[]) => {
  const valid = stages.filter((stage) => !stage.retractedAt).sort((a, b) => a.assessedOn.localeCompare(b.assessedOn));
  const current = valid.at(-1) ?? null;
  return {
    current: current ? { stage: current.stage, assessedOn: current.assessedOn } : null,
    highest: valid.length ? Math.max(...valid.map((stage) => stage.stage)) : null,
  };
};
