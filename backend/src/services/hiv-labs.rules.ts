/**
 * Suivi biologique du VIH (charge virale, CD4) : règles sans accès base.
 * Seuils repris des recommandations OMS (2021-2023) ; à valider par l'équipe médicale et à ajuster au protocole national.
 */

/** Charge virale ≤ 50 copies/mL : indétectable en pratique clinique. */
export const VL_UNDETECTABLE_MAX = 50;
/** Au-delà de 1000 copies/mL : charge virale non supprimée (OMS). */
export const VL_SUPPRESSED_MAX = 1000;
/** CD4 < 200 cellules/µL : maladie VIH avancée (OMS). */
export const CD4_ADVANCED_MAX = 199;
export const CD4_LOW_MAX = 499;

export type ViralLoadStatus = "UNDETECTABLE" | "LOW_LEVEL" | "UNSUPPRESSED";
export type Cd4Status = "ADVANCED" | "LOW" | "NORMAL";

export type LabRow = { type: "VIRAL_LOAD" | "CD4"; value: number | null; belowDetection: boolean; sampledOn: string };

export const viralLoadStatus = (row: Pick<LabRow, "value" | "belowDetection">): ViralLoadStatus => {
  if (row.belowDetection || (row.value ?? 0) <= VL_UNDETECTABLE_MAX) return "UNDETECTABLE";
  return row.value! <= VL_SUPPRESSED_MAX ? "LOW_LEVEL" : "UNSUPPRESSED";
};

export const cd4Status = (value: number): Cd4Status => value <= CD4_ADVANCED_MAX ? "ADVANCED" : value <= CD4_LOW_MAX ? "LOW" : "NORMAL";

const byDateDesc = (a: LabRow, b: LabRow) => b.sampledOn.localeCompare(a.sampledOn);

export const addMonths = (date: string, months: number) => {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCMonth(value.getUTCMonth() + months);
  return value.toISOString().slice(0, 10);
};

/**
 * Échec virologique suspecté : les deux dernières charges virales sont non supprimées (> 1000 copies/mL).
 * L'OMS demande un renforcement de l'observance entre les deux mesures avant de conclure et d'envisager la ligne suivante.
 */
export const failureSuspected = (rows: readonly LabRow[]) => {
  const [last, previous] = rows.filter((row) => row.type === "VIRAL_LOAD").sort(byDateDesc);
  return Boolean(last && previous && viralLoadStatus(last) === "UNSUPPRESSED" && viralLoadStatus(previous) === "UNSUPPRESSED");
};

/**
 * Prochaine charge virale conseillée (OMS) : 6 mois après le début des ARV, puis tous les 12 mois ;
 * 3 mois après une charge virale détectable (contrôle après renforcement de l'observance). Null sans traitement ARV.
 */
export const nextViralLoadDue = (rows: readonly LabRow[], arvStartedOn: string | null) => {
  if (!arvStartedOn) return null;
  const [last] = rows.filter((row) => row.type === "VIRAL_LOAD" && row.sampledOn >= arvStartedOn).sort(byDateDesc);
  if (!last) return addMonths(arvStartedOn, 6);
  return addMonths(last.sampledOn, viralLoadStatus(last) === "UNDETECTABLE" ? 12 : 3);
};

export type LabSummary = {
  viralLoad: { latest: LabRow | null; status: ViralLoadStatus | null; failureSuspected: boolean; nextDueOn: string | null; overdue: boolean };
  cd4: { latest: LabRow | null; status: Cd4Status | null };
};

export const summarizeLabs = (rows: readonly LabRow[], arvStartedOn: string | null, today: string): LabSummary => {
  const sorted = [...rows].sort(byDateDesc);
  const vl = sorted.find((row) => row.type === "VIRAL_LOAD") ?? null;
  const cd4 = sorted.find((row) => row.type === "CD4") ?? null;
  const nextDueOn = nextViralLoadDue(rows, arvStartedOn);
  return {
    viralLoad: { latest: vl, status: vl ? viralLoadStatus(vl) : null, failureSuspected: failureSuspected(rows), nextDueOn, overdue: Boolean(nextDueOn && nextDueOn < today) },
    cd4: { latest: cd4, status: cd4 && cd4.value !== null ? cd4Status(cd4.value) : null },
  };
};

/* ---------- Alertes ---------- */

export type DesiredLabAlert = { type: "VIROLOGICAL" | "LOW_CD4"; severity: "MEDIUM" | "HIGH"; title: string; message: string; data: Record<string, unknown> };

const formatCopies = (value: number) => new Intl.NumberFormat("fr-FR").format(value);

/** Alertes attendues d'après les derniers résultats. Une charge virale indétectable ou des CD4 remontés lèvent l'alerte correspondante. */
export const desiredLabAlerts = (rows: readonly LabRow[]): Record<"VIROLOGICAL" | "LOW_CD4", DesiredLabAlert | null> => {
  const sorted = [...rows].sort(byDateDesc);
  const vl = sorted.find((row) => row.type === "VIRAL_LOAD");
  const cd4 = sorted.find((row) => row.type === "CD4");
  let virological: DesiredLabAlert | null = null;
  if (vl && viralLoadStatus(vl) === "UNSUPPRESSED") {
    virological = failureSuspected(rows)
      ? { type: "VIROLOGICAL", severity: "HIGH", title: "Échec virologique suspecté",
        message: `Deux charges virales consécutives au-dessus de ${formatCopies(VL_SUPPRESSED_MAX)} copies/mL (dernière : ${formatCopies(vl.value!)} le ${vl.sampledOn}). Vérifier l'observance et envisager un changement de ligne.`,
        data: { value: vl.value, sampledOn: vl.sampledOn, failureSuspected: true } }
      : { type: "VIROLOGICAL", severity: "MEDIUM", title: "Charge virale non supprimée",
        message: `${formatCopies(vl.value!)} copies/mL le ${vl.sampledOn}. Renforcer l'observance et contrôler la charge virale dans 3 mois.`,
        data: { value: vl.value, sampledOn: vl.sampledOn, failureSuspected: false } };
  }
  const lowCd4 = cd4 && cd4.value !== null && cd4Status(cd4.value) === "ADVANCED"
    ? { type: "LOW_CD4" as const, severity: "HIGH" as const, title: "CD4 bas : maladie VIH avancée",
      message: `${cd4.value} CD4/µL le ${cd4.sampledOn}. Rechercher les infections opportunistes (tuberculose, cryptococcose) et discuter la prophylaxie.`,
      data: { value: cd4.value, sampledOn: cd4.sampledOn } }
    : null;
  return { VIROLOGICAL: virological, LOW_CD4: lowCd4 };
};

export type LabAlertPlan =
  | { action: "NONE" }
  | { action: "CREATE"; alert: DesiredLabAlert }
  | { action: "UPDATE"; id: string; alert: DesiredLabAlert; reopen: boolean }
  | { action: "RESOLVE"; id: string; reason: string };

/** Comparaison avec l'alerte active du même type : création, mise à jour (rouverte si elle s'aggrave), ou levée. */
export const planLabAlert = (desired: DesiredLabAlert | null, active: { id: string; status: "OPEN" | "ACKNOWLEDGED"; severity: string; data: unknown } | null, reason: string): LabAlertPlan => {
  if (!active) return desired ? { action: "CREATE", alert: desired } : { action: "NONE" };
  if (!desired) return { action: "RESOLVE", id: active.id, reason };
  const previous = active.data as { sampledOn?: string } | null;
  if (previous?.sampledOn === desired.data.sampledOn && active.severity === desired.severity) return { action: "NONE" };
  return { action: "UPDATE", id: active.id, alert: desired, reopen: active.status === "ACKNOWLEDGED" && desired.severity === "HIGH" && active.severity !== "HIGH" };
};

/* ---------- Indicateurs (tableau de bord) ---------- */

export type PatientVirology = { onArv: boolean; summary: LabSummary; recentViralLoad: boolean };

/**
 * Indicateurs de suivi des patients sous ARV : part ayant une charge virale de moins de 12 mois,
 * part indétectable parmi eux (3e objectif 95-95-95), contrôles en retard, échecs suspectés.
 */
export const virologyStatistics = (patients: readonly PatientVirology[]) => {
  const onArv = patients.filter((item) => item.onArv);
  const tested = onArv.filter((item) => item.recentViralLoad);
  return {
    onArv: onArv.length,
    withRecentViralLoad: tested.length,
    suppressed: tested.filter((item) => item.summary.viralLoad.status !== "UNSUPPRESSED").length,
    undetectable: tested.filter((item) => item.summary.viralLoad.status === "UNDETECTABLE").length,
    overdue: onArv.filter((item) => item.summary.viralLoad.overdue).length,
    failureSuspected: onArv.filter((item) => item.summary.viralLoad.failureSuspected).length,
    advancedDisease: patients.filter((item) => item.summary.cd4.status === "ADVANCED").length,
  };
};
