import { virologyStatistics, type PatientVirology } from "./hiv-labs.rules.js";

/**
 * Statistiques agrégées par établissement, province ou pays (F27) : uniquement des effectifs, jamais de donnée individuelle.
 * Un pourcentage calculé sur moins de MIN_DENOMINATOR patients n'est pas publié (trop peu fiable, et risque de ré-identification).
 */

export const MIN_DENOMINATOR = 5;
/** Seuil de bonne observance sur 30 jours (même seuil que l'affichage en vert côté médecin). */
export const GOOD_ADHERENCE = 0.8;
export const INTAKE_CATEGORIES = ["PLANT", "SELF_MEDICATION", "SUPPLEMENT", "ALCOHOL", "OTHER"] as const;

export type PatientFacts = {
  patientId: string;
  etablissementId: string;
  province: string | null;
  arvLine: number | null;
  changedLine: boolean;
  /** Prises évaluables et prises faites sur 30 jours. */
  done30: number;
  evaluated30: number;
  virology: PatientVirology;
  intakeCategories: readonly string[];
  sideEffects30: number;
  activeAlerts: number;
};

/** Part (0 à 1), ou null si le dénominateur est trop petit pour être publié. */
export const share = (count: number, total: number) => total >= MIN_DENOMINATOR ? count / total : null;

export const aggregateIndicators = (facts: readonly PatientFacts[]) => {
  const onArv = facts.filter((item) => item.arvLine !== null);
  const measured = facts.filter((item) => item.evaluated30 > 0);
  const done = measured.reduce((sum, item) => sum + item.done30, 0);
  const evaluated = measured.reduce((sum, item) => sum + item.evaluated30, 0);
  const goodAdherence = measured.filter((item) => item.done30 / item.evaluated30 >= GOOD_ADHERENCE).length;
  const virology = virologyStatistics(facts.map((item) => item.virology));
  const declaring = facts.filter((item) => item.intakeCategories.length > 0);
  const byLine = { 1: 0, 2: 0, 3: 0 } as Record<1 | 2 | 3, number>;
  for (const item of onArv) if (item.arvLine === 1 || item.arvLine === 2 || item.arvLine === 3) byLine[item.arvLine] += 1;
  const changed = onArv.filter((item) => item.changedLine).length;

  return {
    patients: facts.length,
    adherence: {
      measuredPatients: measured.length, done, evaluated,
      // Observance moyenne pondérée par les prises (toutes les prises évaluées de la population).
      rate: measured.length >= MIN_DENOMINATOR && evaluated ? done / evaluated : null,
      goodAdherence, goodAdherenceShare: share(goodAdherence, measured.length),
    },
    lines: {
      onArv: onArv.length, byLine, changed,
      byLineShare: { 1: share(byLine[1], onArv.length), 2: share(byLine[2], onArv.length), 3: share(byLine[3], onArv.length) },
      changedShare: share(changed, onArv.length),
    },
    virology: {
      ...virology,
      testedShare: share(virology.withRecentViralLoad, virology.onArv),
      suppressedShare: share(virology.suppressed, virology.withRecentViralLoad),
    },
    otherIntakes: {
      declaring: declaring.length,
      declaringShare: share(declaring.length, facts.length),
      byCategory: Object.fromEntries(INTAKE_CATEGORIES.map((category) => [category, facts.filter((item) => item.intakeCategories.includes(category)).length])) as Record<(typeof INTAKE_CATEGORIES)[number], number>,
    },
    sideEffects30: facts.reduce((sum, item) => sum + item.sideEffects30, 0),
    activeAlerts: facts.reduce((sum, item) => sum + item.activeAlerts, 0),
  };
};

export type Indicators = ReturnType<typeof aggregateIndicators>;

/** Regroupe les patients (par établissement, par province…) et calcule les indicateurs de chaque groupe, du plus grand au plus petit. */
export const indicatorsBy = <K extends string>(facts: readonly PatientFacts[], keyOf: (item: PatientFacts) => K) => {
  const groups = new Map<K, PatientFacts[]>();
  for (const item of facts) {
    const key = keyOf(item);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups].map(([key, items]) => ({ key, indicators: aggregateIndicators(items) }))
    .sort((a, b) => b.indicators.patients - a.indicators.patients);
};

export type CareStatusCount = "ACTIVE" | "TRANSFERRED_OUT" | "LOST_TO_FOLLOW_UP" | "STOPPED" | "DECEASED";

/**
 * Rétention en soins (P3) : répartition des patients du périmètre par statut de suivi.
 * Sous MIN_DENOMINATOR patients au total, rien n'est publié (un seul décès identifierait la personne).
 */
export const retentionSummary = (statuses: readonly CareStatusCount[]) => {
  const total = statuses.length;
  if (total < MIN_DENOMINATOR) return { total, published: false as const };
  const counts = { ACTIVE: 0, TRANSFERRED_OUT: 0, LOST_TO_FOLLOW_UP: 0, STOPPED: 0, DECEASED: 0 } as Record<CareStatusCount, number>;
  for (const status of statuses) counts[status] += 1;
  const inCare = counts.ACTIVE + counts.LOST_TO_FOLLOW_UP;
  return { total, published: true as const, counts, inCare, retainedShare: counts.ACTIVE / total };
};
