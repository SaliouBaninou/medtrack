import type { Dose, DoseStatus, ReasonCode } from "./doses";

/** Réponse enregistrée sur le téléphone, pas encore acceptée par le serveur. */
export type QueuedResponse = {
  /** UUID créé sur le téléphone : renvoyer la même réponse n'a aucun effet côté serveur. */
  eventId: string;
  doseId: string;
  type: "TAKEN" | "NOT_TAKEN" | "SNOOZED";
  /** Heure de la réponse sur le téléphone, et non heure d'envoi : un envoi tardif ne compte pas comme un retard. */
  deviceTime: string;
  source: "APP" | "NOTIFICATION";
  reasons: { code: ReasonCode; detail?: string }[];
  queuedAt: string;
  attempts: number;
};

const ANSWERABLE: DoseStatus[] = ["PENDING", "MISSED"];

/**
 * Applique les réponses en attente au planning (affichage hors ligne), avec les mêmes règles que le serveur :
 * la première réponse fait foi, une prise déjà renseignée ne change plus, le retard se compte depuis l'heure du téléphone.
 * Les prises concernées sont marquées `pendingSync`.
 */
export const applyPendingResponses = (doses: Dose[], queue: QueuedResponse[], lateToleranceMinutes: number): Dose[] => {
  if (!queue.length) return doses;
  const byDose = new Map<string, QueuedResponse[]>();
  for (const item of [...queue].sort((a, b) => a.queuedAt.localeCompare(b.queuedAt))) {
    byDose.set(item.doseId, [...(byDose.get(item.doseId) ?? []), item]);
  }
  return doses.map((original) => {
    const pending = byDose.get(original.id);
    if (!pending) return original;
    let dose: Dose = original;
    for (const item of pending) {
      if (!ANSWERABLE.includes(dose.status)) break;
      if (item.type === "SNOOZED") {
        dose = { ...dose, snoozeCount: dose.snoozeCount + 1, pendingSync: true };
      } else if (item.type === "NOT_TAKEN") {
        dose = { ...dose, status: "NOT_TAKEN", respondedAt: item.deviceTime, delayMinutes: null, reasons: item.reasons.map((reason) => ({ code: reason.code, detail: reason.detail ?? null })), pendingSync: true };
      } else {
        const delayMinutes = Math.max(0, Math.round((new Date(item.deviceTime).getTime() - new Date(dose.scheduledAt).getTime()) / 60_000));
        dose = { ...dose, status: delayMinutes <= lateToleranceMinutes ? "TAKEN" : "TAKEN_LATE", respondedAt: item.deviceTime, delayMinutes, pendingSync: true };
      }
    }
    return dose;
  });
};
