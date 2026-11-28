import { useSyncExternalStore } from "react";
import { Platform } from "react-native";
import Storage from "expo-sqlite/kv-store";
import * as Crypto from "expo-crypto";
import { getApi, isUnreachable, postApi } from "./api";
import type { QueuedResponse } from "./offline-merge";
import type { DoseResponse, Planning, ResponseResult } from "./doses";

/**
 * Données hors ligne du patient connecté (étape 6) : dernier planning reçu, identifiant patient,
 * et file des réponses à envoyer. Tout est rangé sous l'identifiant du compte et effacé à la déconnexion.
 */

export type Rejection = { eventId: string; doseId: string; message: string; at: string };
export type OfflineState = {
  /** Réponses enregistrées sur le téléphone, pas encore acceptées par le serveur. */
  pending: number;
  /** Le dernier chargement du planning a échoué : l'écran montre la copie locale. */
  offline: boolean;
  /** Date du planning affiché (dernière synchronisation réussie). */
  syncedAt: string | null;
  /** Réponses refusées par le serveur à l'envoi (prise déjà renseignée ailleurs, traitement modifié…). */
  rejected: Rejection[];
};

const BATCH = 50;
let owner: string | null = null;
let ready: Promise<void> = Promise.resolve();
let queue: QueuedResponse[] = [];
let state: OfflineState = { pending: 0, offline: false, syncedAt: null, rejected: [] };
const listeners = new Set<() => void>();

const key = (name: string) => `medtrack:${owner}:${name}`;
const setState = (patch: Partial<OfflineState>) => {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
};
/** Le stockage local n'est utilisé que sur iOS et Android ; sur le web, la file reste en mémoire. */
const persistent = Platform.OS !== "web";
const readJson = async <T>(name: string): Promise<T | null> => {
  if (!persistent || !owner) return null;
  try {
    const raw = await Storage.getItem(key(name));
    return raw ? JSON.parse(raw) as T : null;
  } catch {
    return null;
  }
};
const writeJson = async (name: string, value: unknown) => { if (persistent && owner) await Storage.setItem(key(name), JSON.stringify(value)); };
const persistQueue = async () => { await writeJson("outbox", queue); setState({ pending: queue.length }); };

/** Compte dont les données locales sont utilisées (null = personne de connecté). */
export const setOfflineOwner = (userId: string | null) => {
  if (userId === owner) return ready;
  owner = userId;
  queue = [];
  state = { pending: 0, offline: false, syncedAt: null, rejected: [] };
  listeners.forEach((listener) => listener());
  ready = userId ? (async () => {
    queue = (await readJson<QueuedResponse[]>("outbox")) ?? [];
    const cached = await readJson<{ savedAt: string }>("planning");
    setState({ pending: queue.length, syncedAt: cached?.savedAt ?? null });
  })() : Promise.resolve();
  return ready;
};

/** Efface les données de santé du compte sur ce téléphone (déconnexion). */
export const clearOfflineData = async (userId: string) => {
  if (!persistent) return;
  const prefix = `medtrack:${userId}:`;
  const keys = (await Storage.getAllKeys().catch(() => [] as string[])).filter((item) => item.startsWith(prefix));
  await Promise.all(keys.map((item) => Storage.removeItem(item).catch(() => undefined)));
};

export const getPendingResponses = () => queue;

/* ---------- Copie locale des lectures (dossier, ordonnances, observance, déclarations…) ---------- */

export type Cached<T> = { data: T; fromCache: boolean; savedAt: string };

/**
 * Lecture avec copie locale SQLite : en ligne, la réponse du serveur est renvoyée et enregistrée ;
 * sans connexion (ou serveur injoignable), la dernière copie est renvoyée avec sa date.
 * Un vrai refus du serveur (403, 404 métier) n'est jamais masqué par la copie.
 */
export const cachedGet = async <T>(path: string): Promise<Cached<T>> => {
  await ready;
  const name = `cache:${path}`;
  try {
    const data = await getApi<T>(path);
    const savedAt = new Date().toISOString();
    await writeJson(name, { savedAt, data }).catch(() => undefined);
    return { data, fromCache: false, savedAt };
  } catch (error) {
    if (!isUnreachable(error)) throw error;
    const cached = await readJson<{ savedAt: string; data: T }>(name);
    if (!cached) throw error;
    return { data: cached.data, fromCache: true, savedAt: cached.savedAt };
  }
};

export const savePlanning = async (planning: Planning) => {
  await ready;
  if (!owner) return;
  const savedAt = new Date().toISOString();
  await writeJson("planning", { savedAt, planning }).catch(() => undefined);
  setState({ offline: false, syncedAt: savedAt });
};

export const loadCachedPlanning = async () => {
  await ready;
  if (!owner) return null;
  const cached = await readJson<{ savedAt: string; planning: Planning }>("planning");
  setState({ offline: true, syncedAt: cached?.savedAt ?? null });
  return cached;
};

export const savePatientId = async (patientId: string) => { await ready; if (owner) await writeJson("patient-id", patientId).catch(() => undefined); };
export const loadPatientId = async () => { await ready; return owner ? readJson<string>("patient-id") : null; };

/** Enregistre des réponses sur le téléphone avec leur identifiant et leur heure : elles survivent à une fermeture de l'app. */
export const enqueueResponses = async (responses: DoseResponse[]) => {
  await ready;
  const now = new Date().toISOString();
  const entries: QueuedResponse[] = responses.map((response) => ({
    eventId: Crypto.randomUUID(), doseId: response.doseId, type: response.type, deviceTime: now,
    source: response.source ?? "APP", reasons: response.reasons ?? [], queuedAt: now, attempts: 0,
  }));
  queue = [...queue, ...entries];
  await persistQueue();
  return entries;
};

let flushing: Promise<Map<string, ResponseResult>> | null = null;

/**
 * Envoie la file au serveur, par lots, dans l'ordre. Une réponse acceptée (ou déjà reçue) quitte la file ; une réponse
 * refusée pour une raison métier aussi, et le refus est signalé au patient. Si le serveur est injoignable, tout reste en file.
 */
export const flushOutbox = (patientId: string) => {
  flushing ??= (async () => {
    await ready;
    const results = new Map<string, ResponseResult>();
    while (queue.length) {
      const batch = queue.slice(0, BATCH);
      let response: { results: ResponseResult[] };
      try {
        response = await postApi<{ results: ResponseResult[]; message?: string }>(`patients/${patientId}/doses/responses`, {
          responses: batch.map(({ eventId, doseId, type, deviceTime, source, reasons }) => ({ eventId, doseId, type, deviceTime, source, reasons })),
        });
      } catch (error) {
        queue = queue.map((item) => batch.some((sent) => sent.eventId === item.eventId) ? { ...item, attempts: item.attempts + 1 } : item);
        await persistQueue();
        if (isUnreachable(error)) setState({ offline: true });
        break;
      }
      const done = new Set<string>();
      const rejected: Rejection[] = [];
      for (const result of response.results) {
        results.set(result.eventId, result);
        done.add(result.eventId);
        const sent = batch.find((item) => item.eventId === result.eventId);
        // Un report refusé (limite atteinte, prise passée) n'a pas d'intérêt pour le patient.
        if (!result.ok && sent && sent.type !== "SNOOZED") rejected.push({ eventId: result.eventId, doseId: result.doseId, message: result.message, at: new Date().toISOString() });
      }
      queue = queue.filter((item) => !done.has(item.eventId));
      await persistQueue();
      if (rejected.length) setState({ rejected: [...state.rejected, ...rejected] });
      if (!done.size) break;
    }
    return results;
  })().finally(() => { flushing = null; });
  return flushing;
};

export const dismissRejections = () => setState({ rejected: [] });

export const useOfflineState = () => useSyncExternalStore(
  (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
  () => state,
  () => state,
);
