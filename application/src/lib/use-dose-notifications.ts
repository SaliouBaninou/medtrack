import { useEffect, useRef } from "react";
import { AppState, Platform } from "react-native";
import { router } from "expo-router";
import * as Notifications from "expo-notifications";
import * as Network from "expo-network";
import { ACTION_NOT_TAKEN, ACTION_SNOOZE, ACTION_TAKEN, cancelAllDoseAlarms, isAlarmData, rescheduleDoseAlarms, scheduleSnooze, setupDoseAlarms, type AlarmData } from "./dose-alarms";
import { updateDoseBadge } from "./dose-badge";
import { cachedGet, clearOfflineData, setOfflineOwner } from "./offline-store";
import { fetchPlanning, getMyPatientId, resetPatientCache, sendResponses, syncDeviceTimeZone } from "./doses";
import { resourcePaths, warmOfflineCache } from "./offline-resources";
import { cancelAppointmentReminders, rescheduleAppointmentReminders, type Appointment } from "./appointments";

/** Recharge le planning et reprogramme les alarmes. Silencieux en cas d'échec : les alarmes déjà programmées restent. */
export const refreshDoseAlarms = async () => {
  try {
    const planning = await fetchPlanning();
    updateDoseBadge(planning.doses);
    await rescheduleDoseAlarms(planning.doses);
    // En ligne : copie locale de tout ce que le patient peut consulter, pour l'usage hors connexion.
    if (planning.source !== "cache") void getMyPatientId().then(warmOfflineCache).catch(() => undefined);
    // Rappels de rendez-vous : reprogrammés depuis la dernière liste connue (copie locale hors connexion).
    void getMyPatientId()
      .then((patientId) => cachedGet<{ appointments: Appointment[] }>(resourcePaths.appointments(patientId)))
      .then((result) => rescheduleAppointmentReminders(result.data.appointments))
      .catch(() => undefined);
    return planning;
  } catch {
    return null;
  }
};

const handled = new Set<string>();

/** Horaire dont l'écran d'alarme est affiché (évite de l'ouvrir deux fois). */
let activeAlarm: string | null = null;
export const setActiveAlarm = (slot: string | null) => { activeAlarm = slot; };

/**
 * Écran d'alarme plein écran, à glisser pour répondre. `ring` : sonnerie en boucle (app ouverte à l'heure de la prise) ;
 * sans sonnerie quand le patient vient de toucher la notification, qui a déjà sonné.
 */
const openAlarmScreen = (data: AlarmData, ring = true) => {
  if (activeAlarm === data.scheduledAt) return;
  activeAlarm = data.scheduledAt;
  router.push({ pathname: "/alarm", params: { slot: data.scheduledAt, snoozeCount: String(data.snoozeCount), ring: ring ? "1" : "0" } });
};

const handleResponse = async (response: Notifications.NotificationResponse, coldStart = false) => {
  const request = response.notification.request;
  const key = `${request.identifier}|${response.actionIdentifier}|${response.notification.date}`;
  if (handled.has(key)) return;
  handled.add(key);
  await Notifications.clearLastNotificationResponseAsync().catch(() => undefined);

  const data = request.content.data;
  if (!isAlarmData(data)) return;
  await Notifications.dismissNotificationAsync(request.identifier).catch(() => undefined);

  if (response.actionIdentifier === ACTION_SNOOZE) {
    // Le report local fonctionne sans réseau ; le serveur le compte s'il est joignable.
    await scheduleSnooze(data);
    await sendResponses(data.doseIds.map((doseId) => ({ doseId, type: "SNOOZED", source: "NOTIFICATION" }))).catch(() => undefined);
    return;
  }
  // App lancée par la notification : l'accueil sert de fond (et non l'écran de bienvenue).
  if (coldStart) router.replace("/(tabs)/(accueil)");
  // Boutons « J'ai pris » / « Pas pris » de la notification : réponse rapide, sans passer par l'alarme.
  if (response.actionIdentifier === ACTION_TAKEN || response.actionIdentifier === ACTION_NOT_TAKEN) {
    router.push({ pathname: "/dose-response", params: { slot: data.scheduledAt, action: response.actionIdentifier === ACTION_TAKEN ? "taken" : "not_taken" } });
    return;
  }
  // Appui sur la notification : écran d'alarme à glisser. La notification a déjà sonné : pas de nouvelle sonnerie.
  openAlarmScreen(data, false);
};

/**
 * Alarmes et données hors ligne du patient connecté : préparation, fuseau horaire de l'appareil, envoi des réponses
 * en attente au retour du réseau ou au premier plan, et traitement des réponses aux notifications.
 * À la déconnexion, les alarmes et les données de santé gardées sur le téléphone sont effacées.
 */
export function useDoseNotifications(patientUserId: string | null, sessionPending: boolean) {
  const previousOwner = useRef<string | null>(null);

  useEffect(() => {
    if (Platform.OS === "web" || sessionPending) return;
    if (!patientUserId) {
      const previous = previousOwner.current;
      if (previous) {
        void cancelAllDoseAlarms();
        void cancelAppointmentReminders();
        resetPatientCache();
        updateDoseBadge([]);
        void setOfflineOwner(null).then(() => clearOfflineData(previous));
      }
      previousOwner.current = null;
      return;
    }
    previousOwner.current = patientUserId;
    void setOfflineOwner(patientUserId);

    void setupDoseAlarms()
      .then(() => syncDeviceTimeZone().catch(() => null))
      .then(() => refreshDoseAlarms());

    const subscription = Notifications.addNotificationResponseReceivedListener((response) => { void handleResponse(response); });
    void Notifications.getLastNotificationResponseAsync().then((response) => { if (response) void handleResponse(response, true); });
    const received = Notifications.addNotificationReceivedListener((notification) => {
      const data = notification.request.content.data;
      if (isAlarmData(data) && AppState.currentState === "active") openAlarmScreen(data);
    });
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") void syncDeviceTimeZone().catch(() => null).then(() => refreshDoseAlarms());
    });
    // Retour du réseau : les réponses données hors ligne partent tout de suite (refreshDoseAlarms vide la file d'abord).
    const network = Network.addNetworkStateListener(({ isConnected, isInternetReachable }) => {
      if (isConnected && isInternetReachable !== false) void refreshDoseAlarms();
    });
    return () => { subscription.remove(); received.remove(); appState.remove(); network.remove(); };
  }, [patientUserId, sessionPending]);
}
