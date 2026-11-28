import type { PrescriptionItemInput, Schedule } from "../zod-schema/prescriptions.js";

/**
 * Versionnage des lignes d'ordonnance (F07 v1.1), sans accès base.
 * Une ligne modifiée n'est jamais réécrite : sa version courante est fermée et une nouvelle version est créée.
 */

export type CurrentLine = {
  id: string;
  lineageId: string;
  version: number;
  medicationId: string;
  doseQuantity: string;
  doseUnit: string;
  schedule: Schedule;
  instructions: string | null;
};

export type NewLineVersion = Omit<PrescriptionItemInput, "lineageId"> & { lineageId: string; version: number };

export type LinePlan =
  | { ok: true; keep: CurrentLine[]; close: CurrentLine[]; create: NewLineVersion[] }
  | { ok: false; error: string };

/** Forme canonique d'un planning : heures et jours triés, pour comparer deux plannings saisis dans un ordre différent. */
export const normalizeSchedule = (schedule: Schedule): Schedule => {
  const times = [...new Set(schedule.times)].sort();
  if (schedule.type === "WEEKLY") return { type: "WEEKLY", days: [...new Set(schedule.days)].sort((a, b) => a - b), times };
  if (schedule.type === "INTERVAL") return { type: "INTERVAL", everyDays: schedule.everyDays, times };
  return { type: "DAILY", times };
};

const sameContent = (line: CurrentLine, input: PrescriptionItemInput) =>
  line.medicationId === input.medicationId &&
  line.doseQuantity === input.doseQuantity &&
  line.doseUnit === input.doseUnit &&
  (line.instructions ?? "") === (input.instructions ?? "") &&
  JSON.stringify(normalizeSchedule(line.schedule)) === JSON.stringify(normalizeSchedule(input.schedule));

export const planLineChanges = (
  current: CurrentLine[],
  incoming: PrescriptionItemInput[],
  newLineageId: () => string,
): LinePlan => {
  const byLineage = new Map(current.map((line) => [line.lineageId, line]));
  const seen = new Set<string>();
  const keep: CurrentLine[] = [];
  const close: CurrentLine[] = [];
  const create: NewLineVersion[] = [];

  for (const input of incoming) {
    const { lineageId, ...content } = input;
    const normalized = { ...content, schedule: normalizeSchedule(content.schedule) };
    if (!lineageId) {
      create.push({ ...normalized, lineageId: newLineageId(), version: 1 });
      continue;
    }
    if (seen.has(lineageId)) return { ok: false, error: "Une même ligne d'ordonnance apparaît deux fois." };
    seen.add(lineageId);
    const existing = byLineage.get(lineageId);
    if (!existing) return { ok: false, error: "Une ligne modifiée n'appartient pas à cette ordonnance ou n'est plus en vigueur." };
    if (sameContent(existing, input)) {
      keep.push(existing);
    } else {
      close.push(existing);
      create.push({ ...normalized, lineageId, version: existing.version + 1 });
    }
  }
  // Une ligne en vigueur absente de la nouvelle version de l'ordonnance est retirée (fermée, jamais supprimée).
  for (const line of current) if (!seen.has(line.lineageId)) close.push(line);

  return { ok: true, keep, close, create };
};
