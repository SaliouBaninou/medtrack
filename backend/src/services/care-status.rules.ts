/**
 * Identifiant patient et statut de suivi (P2.7), sans accès base.
 * Le médecin traitant change le statut (date + motif, historique conservé). Le système ne déclare jamais un patient
 * « perdu de vue » : il le suggère d'après la définition OMS (plus de 28 jours après un rendez-vous manqué, sans contact).
 */

export const CARE_STATUSES = ["ACTIVE", "TRANSFERRED_OUT", "LOST_TO_FOLLOW_UP", "STOPPED", "DECEASED"] as const;
export type CareStatus = (typeof CARE_STATUSES)[number];

/** Statuts qui gardent le traitement en cours (prises, rappels, rendez-vous). Un perdu de vue peut revenir à tout moment. */
export const keepsTreatment = (status: CareStatus) => status === "ACTIVE" || status === "LOST_TO_FOLLOW_UP";
/** Sortie du suivi : prises futures et rendez-vous futurs arrêtés (réversible). */
export const leavesCare = (status: CareStatus) => !keepsTreatment(status);

export const FILE_NUMBER_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} ./_-]*$/u;
/** Numéro de dossier de l'établissement : espaces superflus retirés ; vide = aucun numéro. */
export const normalizeFileNumber = (value: string | null | undefined) => {
  const trimmed = value?.trim().replace(/\s+/g, " ") ?? "";
  return trimmed ? trimmed : null;
};

export type StatusChange = {
  current: CareStatus;
  currentSince: string | null;
  next: CareStatus;
  effectiveOn: string;
  details: string | null;
  /** Annulation d'un décès saisi par erreur : seule façon de quitter le statut « décédé ». */
  correction: boolean;
};

/** Erreurs bloquantes ; null si le changement est accepté. */
export const validateStatusChange = (change: StatusChange, today: string, dateOfBirth: string | null): string | null => {
  if (change.next === change.current) return "Le patient a déjà ce statut.";
  if (change.current === "DECEASED" && !change.correction) return "Un décès ne peut être annulé que comme correction d'une erreur de saisie.";
  if (change.correction && change.current !== "DECEASED") return "La correction ne concerne que l'annulation d'un décès saisi par erreur.";
  if (change.effectiveOn > today) return "La date d'effet ne peut pas être dans le futur.";
  if (dateOfBirth && change.effectiveOn < dateOfBirth) return "La date d'effet est antérieure à la naissance du patient.";
  if (!change.correction && change.currentSince && change.effectiveOn < change.currentSince) return "La date d'effet ne peut pas précéder celle du statut actuel.";
  if (change.next === "TRANSFERRED_OUT" && !change.details?.trim()) return "Indiquez l'établissement de destination du transfert.";
  return null;
};

export const LTFU_DAYS = 28;
const DAY_MS = 86_400_000;

export type LtfuFacts = {
  careStatus: CareStatus;
  /** Dernier rendez-vous marqué « manqué ». */
  lastMissedAt: Date | null;
  /** Dernier contact connu : rendez-vous honoré, consultation, réponse à une prise, changement de statut. */
  lastContactAt: Date | null;
};

/** Suggestion « perdu de vue » (jamais appliquée automatiquement) : null si rien à signaler. */
export const ltfuSuggestion = (facts: LtfuFacts, now: Date): { missedAt: string; days: number } | null => {
  if (facts.careStatus !== "ACTIVE" || !facts.lastMissedAt) return null;
  if (facts.lastContactAt && facts.lastContactAt > facts.lastMissedAt) return null;
  const days = Math.floor((now.getTime() - facts.lastMissedAt.getTime()) / DAY_MS);
  return days > LTFU_DAYS ? { missedAt: facts.lastMissedAt.toISOString(), days } : null;
};
