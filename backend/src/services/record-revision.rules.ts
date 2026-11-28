/**
 * Correction d'une entrée du dossier médical, sans accès base.
 * Compare l'entrée en base aux champs envoyés et ne retient que ce qui change vraiment :
 * une correction sans changement est refusée, et l'historique garde les anciennes valeurs de ces seuls champs.
 */

export type RevisionDiff = {
  changedFields: string[];
  previousValues: Record<string, unknown>;
  newValues: Record<string, unknown>;
};

/** Forme comparable d'une valeur : une date (Date ou chaîne ISO d'un horodatage) devient sa chaîne ISO, une chaîne vide devient null. */
export const comparable = (value: unknown, isTimestamp = false): unknown => {
  if (value === undefined || value === null || value === "") return null;
  if (value instanceof Date) return value.toISOString();
  if (isTimestamp && typeof value === "string") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toISOString();
  }
  return value;
};

/**
 * `changes` ne contient que les champs envoyés (absent = inchangé, null = effacé).
 * `timestampFields` : colonnes horodatées, comparées à l'instant près quel que soit le format reçu.
 */
export const diffEntry = (
  current: Record<string, unknown>,
  changes: Record<string, unknown>,
  editableFields: readonly string[],
  timestampFields: readonly string[] = [],
): RevisionDiff => {
  const diff: RevisionDiff = { changedFields: [], previousValues: {}, newValues: {} };
  for (const field of editableFields) {
    if (!(field in changes) || changes[field] === undefined) continue;
    const isTimestamp = timestampFields.includes(field);
    const before = comparable(current[field], isTimestamp);
    const after = comparable(changes[field], isTimestamp);
    if (before === after) continue;
    diff.changedFields.push(field);
    diff.previousValues[field] = before;
    diff.newValues[field] = after;
  }
  return diff;
};

/** Valeurs à écrire en base : les horodatages redeviennent des Date, les champs effacés des null. */
export const toColumnValues = (newValues: Record<string, unknown>, timestampFields: readonly string[] = []) =>
  Object.fromEntries(Object.entries(newValues).map(([field, value]) => [
    field,
    value !== null && timestampFields.includes(field) ? new Date(String(value)) : value,
  ]));
