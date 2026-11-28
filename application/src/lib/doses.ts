import { getApi, isUnreachable, putApi } from "./api";
import { applyPendingResponses } from "./offline-merge";
import { enqueueResponses, flushOutbox, getPendingResponses, loadCachedPlanning, loadPatientId, savePatientId, savePlanning } from "./offline-store";

export type DoseStatus = "PENDING" | "TAKEN" | "TAKEN_LATE" | "NOT_TAKEN" | "MISSED" | "CANCELLED";
export type ReasonCode =
  | "FORGOT" | "SIDE_EFFECT" | "FEELS_BETTER" | "FEELS_WORSE" | "FEAR_SIDE_EFFECTS" | "OUT_OF_STOCK"
  | "NO_ACCESS" | "SCHEDULE_HARD" | "COST" | "VOLUNTARY_STOP" | "OTHER";

export type Dose = {
  id: string;
  prescriptionId: string;
  scheduledAt: string;
  localDate: string;
  localTime: string;
  responseDeadlineAt: string;
  status: DoseStatus;
  respondedAt: string | null;
  delayMinutes: number | null;
  snoozeCount: number;
  reasons: { code: ReasonCode; detail: string | null }[];
  doseQuantity: string;
  doseUnit: string;
  instructions: string | null;
  medication: { id: string; brandName: string; inn: string | null; dosage: string | null; form: string | null };
  /** Réponse enregistrée sur le téléphone, pas encore envoyée (statut affiché provisoire). */
  pendingSync?: boolean;
};

export type Planning = {
  serverTime: string;
  timeZone: string;
  from: string;
  to: string;
  lateToleranceMinutes: number;
  snooze: { minutes: number; limit: number };
  doses: Dose[];
};

export type DoseResponse = {
  doseId: string;
  type: "TAKEN" | "NOT_TAKEN" | "SNOOZED";
  source?: "APP" | "NOTIFICATION";
  reasons?: { code: ReasonCode; detail?: string }[];
};

export type ResponseResult =
  | { eventId: string; doseId: string; ok: true; status: DoseStatus; delayMinutes: number | null; snoozeCount: number; duplicate?: true; queued?: true }
  | { eventId: string; doseId: string; ok: false; code: string; message: string; status?: DoseStatus };

/** Libellés des motifs de non-prise (F13). Les codes sont stables ; seuls les libellés peuvent changer. */
export const reasonLabels: Record<ReasonCode, string> = {
  FORGOT: "J’ai oublié",
  SIDE_EFFECT: "Effet indésirable",
  FEELS_BETTER: "Je me sens mieux",
  FEELS_WORSE: "Je me sens moins bien",
  FEAR_SIDE_EFFECTS: "Peur des effets indésirables",
  OUT_OF_STOCK: "Plus de médicament",
  NO_ACCESS: "Pas accès à la pharmacie",
  SCHEDULE_HARD: "Horaire difficile à tenir",
  COST: "Trop cher",
  VOLUNTARY_STOP: "J’ai décidé d’arrêter",
  OTHER: "Autre raison",
};

export const statusLabels: Record<DoseStatus, string> = {
  PENDING: "À prendre",
  TAKEN: "Pris",
  TAKEN_LATE: "Pris en retard",
  NOT_TAKEN: "Non pris",
  MISSED: "Sans réponse",
  CANCELLED: "Annulé",
};

/** Une prise peut recevoir une réponse jusqu'à 2 heures avant l'heure prévue (même règle que le serveur). */
export const EARLY_RESPONSE_MS = 2 * 60 * 60 * 1000;
export const isAnswerable = (dose: Dose, now = Date.now()) =>
  (dose.status === "PENDING" || dose.status === "MISSED") && new Date(dose.scheduledAt).getTime() - EARLY_RESPONSE_MS <= now;

let patientIdCache: Promise<string> | null = null;
/** Identifiant patient : demandé au serveur, gardé sur le téléphone pour fonctionner hors ligne. */
export const getMyPatientId = () => {
  patientIdCache ??= getApi<{ patient: { id: string } }>("patients/me")
    .then(({ patient }) => { void savePatientId(patient.id); return patient.id; })
    .catch(async (error: unknown) => {
      const cached = isUnreachable(error) ? await loadPatientId() : null;
      if (cached) { patientIdCache = null; return cached; }
      patientIdCache = null;
      throw error;
    });
  return patientIdCache;
};
export const resetPatientCache = () => { patientIdCache = null; };

export type PlanningResult = Planning & { source: "network" | "cache" };

/**
 * Planning du patient. Envoie d'abord les réponses en attente, puis charge le planning du serveur et le garde sur le téléphone.
 * Hors ligne, renvoie la dernière copie locale. Dans les deux cas, les réponses pas encore envoyées y sont appliquées.
 */
export const fetchPlanning = async (): Promise<PlanningResult> => {
  const patientId = await getMyPatientId();
  if (getPendingResponses().length) await flushOutbox(patientId);
  let planning: Planning;
  let source: PlanningResult["source"] = "network";
  try {
    planning = await getApi<Planning>(`patients/${patientId}/doses`);
    await savePlanning(planning);
  } catch (error) {
    const cached = isUnreachable(error) ? await loadCachedPlanning() : null;
    if (!cached) throw error;
    planning = cached.planning;
    source = "cache";
  }
  return { ...planning, source, doses: applyPendingResponses(planning.doses, getPendingResponses(), planning.lateToleranceMinutes) };
};

/**
 * Enregistre les réponses sur le téléphone puis tente de les envoyer. Sans réseau, elles restent en file et
 * le résultat est provisoire (`queued`) ; elles partiront au retour de la connexion, avec leur heure d'origine.
 */
export const sendResponses = async (responses: DoseResponse[]) => {
  const patientId = await getMyPatientId();
  const entries = await enqueueResponses(responses);
  const sent = await flushOutbox(patientId);
  const results: ResponseResult[] = entries.map((entry) => sent.get(entry.eventId)
    ?? { eventId: entry.eventId, doseId: entry.doseId, ok: true, queued: true, status: entry.type === "TAKEN" ? "TAKEN" : entry.type === "NOT_TAKEN" ? "NOT_TAKEN" : "PENDING", delayMinutes: null, snoozeCount: 0 });
  return { success: results.every((result) => result.ok), queued: results.some((result) => result.ok && result.queued), results };
};

export const syncDeviceTimeZone = async () => {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (!timeZone) return null;
  return putApi<{ success: boolean; changed: boolean; timeZone: string; message?: string }>("patients/me/time-zone", { timeZone });
};

/** Une alarme par horaire : les médicaments prévus à la même heure sont regroupés (F10 v1.1). */
export type DoseSlot = { scheduledAt: string; localDate: string; localTime: string; doses: Dose[] };

export const groupBySlot = (doses: Dose[]): DoseSlot[] => {
  const slots = new Map<string, DoseSlot>();
  for (const dose of doses) {
    const slot = slots.get(dose.scheduledAt) ?? { scheduledAt: dose.scheduledAt, localDate: dose.localDate, localTime: dose.localTime, doses: [] };
    slot.doses.push(dose);
    slots.set(dose.scheduledAt, slot);
  }
  return [...slots.values()].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
};

export const doseLabel = (dose: Dose) => `${dose.doseQuantity} ${dose.doseUnit}`;
