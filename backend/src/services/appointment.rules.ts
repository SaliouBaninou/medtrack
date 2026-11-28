/**
 * Rendez-vous (P2.4), sans accès base.
 * Cycle : SCHEDULED → COMPLETED (honoré) | MISSED (manqué) | CANCELLED (annulé).
 * Une erreur de clôture se corrige entre COMPLETED et MISSED (motif obligatoire) ; une annulation est définitive.
 */

export type AppointmentStatus = "SCHEDULED" | "COMPLETED" | "MISSED" | "CANCELLED";
export type AppointmentType = "CONSULTATION" | "FOLLOW_UP" | "LAB_TEST" | "TREATMENT_RENEWAL" | "PSYCHOLOGICAL" | "OTHER";

const MINUTE = 60_000;
/** Un patient peut arriver un peu en avance : on peut clôturer un rendez-vous jusqu'à 60 min avant l'heure prévue. */
export const EARLY_CLOSING_MINUTES = 60;

export type TransitionDecision = { ok: true; noteRequired: boolean } | { ok: false; message: string };

export const decideTransition = (input: { from: AppointmentStatus; to: AppointmentStatus; scheduledAt: Date; now: Date }): TransitionDecision => {
  const { from, to, scheduledAt, now } = input;
  if (from === to) return { ok: false, message: "Le rendez-vous a déjà ce statut." };
  if (from === "CANCELLED") return { ok: false, message: "Un rendez-vous annulé ne peut plus changer de statut. Planifiez-en un nouveau." };
  if (to === "SCHEDULED") return { ok: false, message: "Pour déplacer un rendez-vous, modifiez sa date." };
  if (to === "CANCELLED") {
    if (from !== "SCHEDULED") return { ok: false, message: "Seul un rendez-vous à venir peut être annulé." };
    return { ok: true, noteRequired: true };
  }
  // Honoré ou manqué : seulement à partir de l'heure du rendez-vous (avec une petite avance).
  if (scheduledAt.getTime() - EARLY_CLOSING_MINUTES * MINUTE > now.getTime()) {
    return { ok: false, message: "Ce rendez-vous n'a pas encore eu lieu : il ne peut pas être déclaré honoré ou manqué." };
  }
  // Correction d'une clôture (honoré ↔ manqué) : motif obligatoire.
  return { ok: true, noteRequired: from !== "SCHEDULED" };
};

/** Rendez-vous passé (fin prévue dépassée) qui n'a pas été clôturé par le professionnel. */
export const needsClosing = (row: { status: AppointmentStatus; scheduledAt: Date; durationMinutes: number }, now: Date) =>
  row.status === "SCHEDULED" && row.scheduledAt.getTime() + row.durationMinutes * MINUTE < now.getTime();

/** Le psychologue ne planifie et ne gère que ses propres séances psychologiques ; le médecin traitant gère tout. */
export const canManageAppointment = (actor: { as: "doctor" | "psychologist"; userId: string }, row: { type: AppointmentType; professionalUserId: string }) =>
  actor.as === "doctor" || (row.type === "PSYCHOLOGICAL" && row.professionalUserId === actor.userId);

/** Rendez-vous manqués d'affilée, du plus récent au plus ancien parmi les rendez-vous clôturés (annulés ignorés). */
export const missedStreak = (rows: readonly { status: AppointmentStatus; scheduledAt: Date }[]) => {
  const closed = rows.filter((row) => row.status === "COMPLETED" || row.status === "MISSED").sort((a, b) => b.scheduledAt.getTime() - a.scheduledAt.getTime());
  let streak = 0;
  for (const row of closed) { if (row.status !== "MISSED") break; streak += 1; }
  return streak;
};

export type MissedAlertPlan =
  | { action: "NONE" }
  | { action: "UPSERT"; severity: "MEDIUM" | "HIGH"; title: string; message: string; data: { streak: number } }
  | { action: "RESOLVE"; reason: string };

/** Alerte « rendez-vous manqué » : moyenne pour un, grave à partir de deux d'affilée ; levée dès qu'un rendez-vous est honoré. */
export const planMissedAppointmentAlert = (streak: number, hasActiveAlert: boolean): MissedAlertPlan => {
  if (streak === 0) return hasActiveAlert ? { action: "RESOLVE", reason: "Le patient a honoré son dernier rendez-vous." } : { action: "NONE" };
  return {
    action: "UPSERT",
    severity: streak >= 2 ? "HIGH" : "MEDIUM",
    title: streak >= 2 ? `${streak} rendez-vous manqués d'affilée` : "Rendez-vous manqué",
    message: streak >= 2 ? `Le patient n'est pas venu à ses ${streak} derniers rendez-vous. Recontactez-le.` : "Le patient n'est pas venu à son dernier rendez-vous.",
    data: { streak },
  };
};
