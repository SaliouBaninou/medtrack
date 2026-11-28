/**
 * Observance et règles d'alerte (F19 à F23 v1.1), sans accès base.
 *
 * Observance = prises effectuées (à l'heure ou en retard) / prises évaluables.
 * Une prise est évaluable quand son sort est connu : prise, non prise déclarée, ou sans réponse (MISSED).
 * Les prises en attente (PENDING, y compris celles dont l'heure est passée mais la fenêtre de réponse pas encore close)
 * et les prises annulées n'entrent pas dans le calcul.
 */

export type DoseOutcome = "PENDING" | "TAKEN" | "TAKEN_LATE" | "NOT_TAKEN" | "MISSED" | "CANCELLED";
export type DoseFact = { status: DoseOutcome; scheduledAt: Date; localDate: string };

export type AdherenceSummary = {
  evaluated: number;
  taken: number;
  takenLate: number;
  notTaken: number;
  missed: number;
  pending: number;
  /** Entre 0 et 1 ; null s'il n'y a encore aucune prise évaluable. */
  rate: number | null;
  /** Part des prises effectuées qui l'ont été à l'heure (dans la tolérance). */
  onTimeRate: number | null;
};

const EVALUATED: DoseOutcome[] = ["TAKEN", "TAKEN_LATE", "NOT_TAKEN", "MISSED"];
const isFailure = (status: DoseOutcome) => status === "NOT_TAKEN" || status === "MISSED";

export const summarize = (doses: DoseFact[]): AdherenceSummary => {
  const count = (status: DoseOutcome) => doses.filter((dose) => dose.status === status).length;
  const taken = count("TAKEN");
  const takenLate = count("TAKEN_LATE");
  const notTaken = count("NOT_TAKEN");
  const missed = count("MISSED");
  const evaluated = taken + takenLate + notTaken + missed;
  const done = taken + takenLate;
  return {
    evaluated, taken, takenLate, notTaken, missed, pending: count("PENDING"),
    rate: evaluated ? done / evaluated : null,
    onTimeRate: done ? taken / done : null,
  };
};

/** Nombre de prises manquées ou non prises d'affilée, en partant de la plus récente prise évaluable. */
export const failureStreak = (doses: DoseFact[]) => {
  const evaluated = doses.filter((dose) => EVALUATED.includes(dose.status)).sort((a, b) => b.scheduledAt.getTime() - a.scheduledAt.getTime());
  let streak = 0;
  for (const dose of evaluated) {
    if (!isFailure(dose.status)) break;
    streak += 1;
  }
  return streak;
};

/** Résumé par jour (date locale du patient), pour le graphique d'observance. */
export const dailySeries = (doses: DoseFact[], dates: string[]) =>
  dates.map((date) => ({ date, ...summarize(doses.filter((dose) => dose.localDate === date)) }));

export type AlertThresholds = {
  /** Nombre de prises manquées d'affilée qui déclenche une alerte grave. */
  consecutiveMisses: number;
  /** Observance sur 7 jours sous laquelle une alerte est créée (moyenne) ou aggravée (grave). */
  lowAdherence: number;
  criticalAdherence: number;
  /** Observance à atteindre pour lever automatiquement l'alerte (un peu au-dessus du seuil, pour éviter les va-et-vient). */
  recoveredAdherence: number;
  /** Prises évaluables minimales sur 7 jours avant de juger l'observance. */
  minimumEvaluated: number;
};

/** Valeurs par défaut du cahier v1.1, à valider par l'équipe médicale (configurables par établissement plus tard). */
export const DEFAULT_THRESHOLDS: AlertThresholds = {
  consecutiveMisses: 3, lowAdherence: 0.8, criticalAdherence: 0.5, recoveredAdherence: 0.85, minimumEvaluated: 6,
};

export type RuleAlertType = "CONSECUTIVE_MISSED" | "LOW_ADHERENCE";
export type Severity = "LOW" | "MEDIUM" | "HIGH";
export type DesiredAlert = { type: RuleAlertType; severity: Severity; title: string; message: string; data: Record<string, unknown> };
export type ActiveAlert = { id: string; type: RuleAlertType; severity: Severity };

export type AlertPlan = {
  create: DesiredAlert[];
  escalate: { id: string; to: DesiredAlert }[];
  resolve: { id: string; reason: string }[];
};

const percent = (rate: number) => `${Math.round(rate * 100)} %`;
const severityRank: Record<Severity, number> = { LOW: 0, MEDIUM: 1, HIGH: 2 };

/**
 * Compare l'état du patient à ses alertes actives. Pas de répétition : tant qu'une alerte d'un type est active,
 * aucune nouvelle n'est créée ; elle peut seulement s'aggraver, ou se lever d'elle-même quand la situation s'améliore.
 */
export const planAlerts = (week: AdherenceSummary, streak: number, active: ActiveAlert[], thresholds = DEFAULT_THRESHOLDS): AlertPlan => {
  const plan: AlertPlan = { create: [], escalate: [], resolve: [] };
  const current = (type: RuleAlertType) => active.find((item) => item.type === type);

  const apply = (type: RuleAlertType, desired: DesiredAlert | null, recovered: boolean, recoveredReason: string) => {
    const existing = current(type);
    if (desired) {
      if (!existing) plan.create.push(desired);
      else if (severityRank[desired.severity] > severityRank[existing.severity]) plan.escalate.push({ id: existing.id, to: desired });
    } else if (existing && recovered) {
      plan.resolve.push({ id: existing.id, reason: recoveredReason });
    }
  };

  apply("CONSECUTIVE_MISSED",
    streak >= thresholds.consecutiveMisses
      ? { type: "CONSECUTIVE_MISSED", severity: "HIGH", title: `${streak} prises manquées d'affilée`, message: `Le patient n'a pas pris ses ${streak} dernières prises (non prises ou sans réponse).`, data: { streak } }
      : null,
    streak === 0, "Le patient a de nouveau pris son traitement.");

  const rate = week.rate;
  const judged = rate !== null && week.evaluated >= thresholds.minimumEvaluated;
  apply("LOW_ADHERENCE",
    judged && rate < thresholds.lowAdherence
      ? { type: "LOW_ADHERENCE", severity: rate < thresholds.criticalAdherence ? "HIGH" : "MEDIUM", title: `Observance faible : ${percent(rate)} sur 7 jours`, message: `${week.taken + week.takenLate} prises effectuées sur ${week.evaluated} prévues ces 7 derniers jours.`, data: { rate, evaluated: week.evaluated } }
      : null,
    judged && rate >= thresholds.recoveredAdherence, `Observance remontée à ${judged ? percent(rate) : "—"} sur 7 jours.`);

  return plan;
};

/** Gravité d'une alerte « effet indésirable » selon la gravité déclarée par le patient. */
export const sideEffectAlertSeverity = (severity: "MILD" | "MODERATE" | "SEVERE"): Severity =>
  severity === "SEVERE" ? "HIGH" : severity === "MODERATE" ? "MEDIUM" : "LOW";
