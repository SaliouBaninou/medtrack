import { DOSE_LATE_TOLERANCE_MINUTES } from "./dose-schedule.js";

/**
 * Réponse du patient à une prise (F11 à F13 v1.1), sans accès base.
 * Règle de conflit : la première réponse reçue fait foi ; une prise déjà renseignée ne change plus.
 * Une prise MISSED peut encore recevoir une réponse tardive (réponse hors ligne synchronisée en retard, par exemple).
 */

export const SNOOZE_LIMIT = 3;
export const SNOOZE_MINUTES = 10;
/** On peut répondre jusqu'à 2 heures avant l'heure prévue (prise avancée), pas avant. */
export const EARLY_RESPONSE_MINUTES = 120;

export type DoseStatus = "PENDING" | "TAKEN" | "TAKEN_LATE" | "NOT_TAKEN" | "MISSED" | "CANCELLED";
export type ResponseType = "TAKEN" | "NOT_TAKEN" | "SNOOZED";

export type DoseState = { status: DoseStatus; scheduledAt: Date; snoozeCount: number };
export type ResponseInput = { type: ResponseType; deviceTime: Date; reasonCount: number };

export type ResponseRefusal = "ALREADY_ANSWERED" | "CANCELLED" | "TOO_EARLY" | "SNOOZE_LIMIT" | "NOT_SNOOZABLE" | "REASON_REQUIRED";

export type ResponseDecision =
  | { ok: true; status: DoseStatus; respondedAt: Date | null; delayMinutes: number | null; snoozeCount: number }
  | { ok: false; code: ResponseRefusal; message: string };

const MINUTE = 60_000;
const refuse = (code: ResponseRefusal, message: string): ResponseDecision => ({ ok: false, code, message });

export const decideResponse = (dose: DoseState, input: ResponseInput, receivedAt: Date): ResponseDecision => {
  if (dose.status === "CANCELLED") return refuse("CANCELLED", "Cette prise a été annulée : le traitement a changé.");
  if (dose.status === "TAKEN" || dose.status === "TAKEN_LATE" || dose.status === "NOT_TAKEN") {
    return refuse("ALREADY_ANSWERED", "Cette prise a déjà été renseignée.");
  }
  // L'horloge de l'appareil ne peut pas être dans le futur par rapport au serveur.
  const at = input.deviceTime < receivedAt ? input.deviceTime : receivedAt;
  if (at.getTime() < dose.scheduledAt.getTime() - EARLY_RESPONSE_MINUTES * MINUTE) {
    return refuse("TOO_EARLY", "Il est trop tôt pour répondre à cette prise.");
  }

  if (input.type === "SNOOZED") {
    if (dose.status !== "PENDING") return refuse("NOT_SNOOZABLE", "Cette prise ne peut plus être reportée.");
    if (dose.snoozeCount >= SNOOZE_LIMIT) return refuse("SNOOZE_LIMIT", `Le rappel ne peut être reporté que ${SNOOZE_LIMIT} fois.`);
    return { ok: true, status: "PENDING", respondedAt: null, delayMinutes: null, snoozeCount: dose.snoozeCount + 1 };
  }
  if (input.type === "NOT_TAKEN") {
    if (input.reasonCount < 1) return refuse("REASON_REQUIRED", "Indiquez au moins un motif de non-prise.");
    return { ok: true, status: "NOT_TAKEN", respondedAt: at, delayMinutes: null, snoozeCount: dose.snoozeCount };
  }
  const delayMinutes = Math.max(0, Math.round((at.getTime() - dose.scheduledAt.getTime()) / MINUTE));
  return {
    ok: true,
    status: delayMinutes <= DOSE_LATE_TOLERANCE_MINUTES ? "TAKEN" : "TAKEN_LATE",
    respondedAt: at,
    delayMinutes,
    snoozeCount: dose.snoozeCount,
  };
};
