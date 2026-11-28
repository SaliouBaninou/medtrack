/**
 * Cycle de vie de l'ordonnance (P2.8), sans accès base.
 * Brouillon (aucune prise, invisible du patient) → validation par le médecin traitant (numéro, signature, contrôle de
 * sécurité bloquant, ligne ARV enregistrée) → en cours / pause → terminée ou arrêtée. Le renouvellement crée un brouillon.
 */

export type PrescriptionStatus = "DRAFT" | "ACTIVE" | "PAUSED" | "COMPLETED" | "CANCELLED";

/** Changements de statut manuels. Un brouillon ne s'active que par la validation ; il peut être abandonné (motif). */
export const STATUS_TRANSITIONS: Record<string, readonly string[]> = {
  DRAFT: ["CANCELLED"],
  ACTIVE: ["PAUSED", "CANCELLED"],
  PAUSED: ["ACTIVE", "CANCELLED"],
};

export const isEditable = (status: string) => status === "DRAFT" || status === "ACTIVE" || status === "PAUSED";

/** Seule une ordonnance validée (même terminée) se renouvelle ; une ordonnance arrêtée appelle une nouvelle prescription réfléchie. */
export const canRenew = (status: string, validatedAt: Date | string | null) =>
  Boolean(validatedAt) && (status === "ACTIVE" || status === "PAUSED" || status === "COMPLETED");

/** Le patient ne voit que les ordonnances validées : ni brouillon, ni brouillon abandonné. */
export const visibleToPatient = (row: { validatedAt: Date | string | null }) => Boolean(row.validatedAt);

const addDays = (date: string, days: number) => {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
};
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Dates proposées pour un renouvellement : dès aujourd'hui, ou au lendemain de la fin prévue si elle est à venir ; même durée. */
export const renewalDates = (source: { startDate: string; endDate: string | null }, today: string) => {
  const startDate = source.endDate && source.endDate >= today ? addDays(source.endDate, 1) : today;
  const endDate = source.endDate ? addDays(startDate, Math.max(daysBetween(source.startDate, source.endDate), 0)) : null;
  return { startDate, endDate };
};

/**
 * Ce que devient l'ordonnance d'origine à la validation de son renouvellement : terminée dès maintenant si la nouvelle
 * commence aujourd'hui (ou avant), sinon sa fin est ramenée à la veille du début de la nouvelle (le job la clôturera).
 * Rien si elle n'est plus en cours.
 */
export const sourceClosure = (source: { status: string; endDate: string | null }, newStart: string, today: string):
  { kind: "COMPLETE_NOW" } | { kind: "END_ON"; endDate: string } | { kind: "NONE" } => {
  if (source.status !== "ACTIVE" && source.status !== "PAUSED") return { kind: "NONE" };
  if (newStart <= today) return { kind: "COMPLETE_NOW" };
  const eve = addDays(newStart, -1);
  return source.endDate && source.endDate <= eve ? { kind: "NONE" } : { kind: "END_ON", endDate: eve };
};

/**
 * Médicaments introuvables ou archivés qui bloquent l'enregistrement : seulement ceux qui ne figuraient pas déjà sur
 * l'ordonnance. Un médicament archivé après la prescription ne doit pas empêcher d'ajuster le reste de l'ordonnance.
 */
export const blockingUnknownMedications = (unknownIds: readonly string[], alreadyPrescribedIds: readonly string[]) => {
  const kept = new Set(alreadyPrescribedIds);
  return unknownIds.filter((id) => !kept.has(id));
};

const UNITS = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize", "dix-sept", "dix-huit", "dix-neuf", "vingt"];

/**
 * Quantité en toutes lettres pour l'ordonnance imprimée (limite les erreurs et les falsifications) :
 * « 1 » → « un », « 0,5 » → « un demi », « 1.5 » → « un et demi ». null si la quantité n'est pas un nombre simple.
 */
export const quantityInWords = (quantity: string): string | null => {
  const value = Number(quantity.trim().replace(",", "."));
  if (!Number.isFinite(value) || value <= 0 || value > 20) return null;
  const whole = Math.floor(value);
  const fraction = Math.round((value - whole) * 100) / 100;
  const fractions: Record<number, string> = { 0: "", 0.25: "quart", 0.5: "demi", 0.75: "trois quarts" };
  if (!(fraction in fractions)) return null;
  if (whole === 0) return fraction === 0.75 ? "trois quarts" : `un ${fractions[fraction]}`;
  return fraction === 0 ? UNITS[whole]! : `${UNITS[whole]} et ${fraction === 0.75 ? "trois quarts" : fractions[fraction]}`;
};
