/**
 * Lignes thérapeutiques ARV (F07), sans accès à la base.
 *
 * - Une ordonnance qui contient au moins un ARV doit préciser sa ligne (1, 2 ou 3) ; les autres n'en ont pas.
 * - La première ligne ARV d'un patient est enregistrée comme mise en place (INITIAL).
 * - Passer à une autre ligne exige une cause (échec, effets indésirables, interactions…) : elle alimente les statistiques
 *   de l'établissement (% de patients ayant changé de ligne, causes du changement).
 */

export const TREATMENT_LINES = [1, 2, 3] as const;
export const LINE_CHANGE_REASONS = ["TREATMENT_FAILURE", "ADVERSE_EFFECTS", "INTERACTIONS", "STOCK_OUT", "SIMPLIFICATION", "OTHER"] as const;
export type LineChangeReason = (typeof LINE_CHANGE_REASONS)[number];
export type LineRecordReason = LineChangeReason | "INITIAL";

export type LineRequest = {
  /** L'ordonnance (telle qu'elle sera enregistrée) contient au moins un médicament de la classe ARV. */
  containsArv: boolean;
  /** Ligne demandée par le médecin. */
  requestedLine: number | null | undefined;
  /** Ligne ARV en vigueur pour le patient (dernière ligne enregistrée), null s'il n'a jamais eu d'ARV. */
  currentLine: number | null;
  /** Cause du changement, exigée seulement si la ligne change. */
  change?: { reason: LineChangeReason; note?: string | undefined } | undefined;
};

export type LineRecord = { fromLine: number | null; toLine: number; reason: LineRecordReason; note: string | null };

export type LineDecision =
  | { ok: true; line: number | null; record: LineRecord | null }
  | { ok: false; code: "ARV_LINE_REQUIRED" | "LINE_ONLY_FOR_ARV" | "LINE_CHANGE_REASON_REQUIRED" | "LINE_CHANGE_NOTE_REQUIRED"; message: string };

export const decideTreatmentLine = ({ containsArv, requestedLine, currentLine, change }: LineRequest): LineDecision => {
  const line = requestedLine ?? null;
  if (!containsArv) {
    return line === null
      ? { ok: true, line: null, record: null }
      : { ok: false, code: "LINE_ONLY_FOR_ARV", message: "La ligne thérapeutique ne s'applique qu'à une ordonnance contenant un antirétroviral (ARV)." };
  }
  if (line === null) return { ok: false, code: "ARV_LINE_REQUIRED", message: "Cette ordonnance contient un antirétroviral : précisez la ligne thérapeutique (1, 2 ou 3)." };
  if (currentLine === null) return { ok: true, line, record: { fromLine: null, toLine: line, reason: "INITIAL", note: null } };
  if (currentLine === line) return { ok: true, line, record: null };
  if (!change) {
    return { ok: false, code: "LINE_CHANGE_REASON_REQUIRED", message: `Le patient est actuellement en ligne ${currentLine} : indiquez la cause du passage en ligne ${line}.` };
  }
  const note = change.note?.trim() || null;
  if (change.reason === "OTHER" && !note) return { ok: false, code: "LINE_CHANGE_NOTE_REQUIRED", message: "Précisez la cause du changement de ligne." };
  return { ok: true, line, record: { fromLine: currentLine, toLine: line, reason: change.reason, note } };
};

export type LineHistoryRow = { patientId: string; fromLine: number | null; toLine: number; reason: LineRecordReason; createdAt: Date };

export type LineStatistics = {
  /** Patients ayant une ligne ARV enregistrée. */
  patientsOnArv: number;
  /** Répartition par ligne en vigueur (dernière ligne de chaque patient). */
  byLine: Record<1 | 2 | 3, number>;
  /** Patients ayant changé au moins une fois de ligne. */
  changedPatients: number;
  /** Causes des changements de ligne (hors mise en place initiale). */
  reasons: { reason: LineChangeReason; count: number }[];
};

/** Statistiques d'établissement (F27) : répartition par ligne, patients ayant changé de ligne, causes. */
export const lineStatistics = (history: readonly LineHistoryRow[]): LineStatistics => {
  const latest = new Map<string, LineHistoryRow>();
  const changed = new Set<string>();
  const reasons = new Map<LineChangeReason, number>();
  for (const row of history) {
    const previous = latest.get(row.patientId);
    if (!previous || row.createdAt >= previous.createdAt) latest.set(row.patientId, row);
    if (row.reason !== "INITIAL") {
      changed.add(row.patientId);
      reasons.set(row.reason, (reasons.get(row.reason) ?? 0) + 1);
    }
  }
  const byLine: Record<1 | 2 | 3, number> = { 1: 0, 2: 0, 3: 0 };
  for (const row of latest.values()) if (row.toLine === 1 || row.toLine === 2 || row.toLine === 3) byLine[row.toLine]++;
  return {
    patientsOnArv: latest.size,
    byLine,
    changedPatients: changed.size,
    reasons: [...reasons].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
  };
};
