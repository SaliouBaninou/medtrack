import type { Dose } from "./doses";

/** Calculs de l'accueil, sans dépendance à React ni au réseau (testables hors de l'app). */
export type DaySummary = { date: string; evaluated: number; taken: number; takenLate: number; rate: number | null };
export type Prescription = { id: string; status: string; startDate: string; endDate: string | null; instructions: string | null; doctorName: string; treatmentLine?: number | null; items: { medication: { id: string; isArv?: boolean } }[] };
export type SideEffectNote = { id: string; description: string; status: "NEW" | "REVIEWED"; medicationName: string | null; doctorNote: string | null; reviewedAt: string | null; createdAt: string };

export type HomeInsights = {
  weekRate: number | null;
  daily: DaySummary[];
  prescriptions: Prescription[] | null;
  notes: SideEffectNote[];
  otherIntakes: OtherIntakeSummary[];
};
/** Ce que le patient prend en plus, tel que résumé sur l'accueil. */
export type OtherIntakeSummary = { id: string; name: string; stoppedOn: string | null; attention: boolean };

/** Jours d'affilée où toutes les prises évaluées ont été faites, en remontant depuis le dernier jour évalué. */
export const perfectStreak = (daily: readonly DaySummary[]) => {
  let streak = 0;
  for (let index = daily.length - 1; index >= 0; index--) {
    const day = daily[index]!;
    if (!day.evaluated) continue;
    if (day.taken + day.takenLate < day.evaluated) break;
    streak++;
  }
  return streak;
};

export type TreatmentLine = {
  key: string;
  name: string;
  detail: string | null;
  dose: string;
  times: string[];
  instructions: string | null;
  endDate: string | null;
  known: boolean;
  /** Ligne thérapeutique si le médicament est un antirétroviral de l'ordonnance. */
  arvLine: number | null;
};

/**
 * Traitements en cours, un par médicament, à partir du planning (doses, horaires, consignes) et des ordonnances
 * (date de fin). Sans les ordonnances (hors connexion), la date de fin est inconnue.
 */
export const treatmentLines = (doses: readonly Dose[], prescriptions: readonly Prescription[] | null, today: string): TreatmentLine[] => {
  const lines = new Map<string, TreatmentLine>();
  for (const dose of doses) {
    if (dose.localDate < today || dose.status === "CANCELLED") continue;
    const key = `${dose.prescriptionId}:${dose.medication.id}`;
    const prescription = prescriptions?.find((item) => item.id === dose.prescriptionId);
    const line = lines.get(key) ?? {
      key, name: dose.medication.brandName,
      detail: [dose.medication.dosage, dose.medication.form].filter(Boolean).join(" · ") || null,
      dose: `${dose.doseQuantity} ${dose.doseUnit}`, times: [],
      instructions: dose.instructions || prescription?.instructions || null,
      endDate: prescription?.endDate ?? null, known: Boolean(prescription),
      arvLine: prescription?.treatmentLine && prescription.items.some((item) => item.medication.id === dose.medication.id && item.medication.isArv) ? prescription.treatmentLine : null,
    };
    if (!line.times.includes(dose.localTime)) line.times.push(dose.localTime);
    lines.set(key, line);
  }
  return [...lines.values()].map((line) => ({ ...line, times: line.times.sort() })).sort((a, b) => (a.times[0] ?? "").localeCompare(b.times[0] ?? ""));
};

/** Jours entre deux dates locales AAAA-MM-JJ. */
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
