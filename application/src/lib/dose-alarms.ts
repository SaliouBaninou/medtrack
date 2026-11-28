import * as Notifications from "expo-notifications";
import { AndroidAudioContentType, AndroidAudioUsage, AndroidImportance, AndroidNotificationVisibility, IosAuthorizationStatus } from "expo-notifications";
import { Platform } from "react-native";
import { groupBySlot, type Dose } from "./doses";

/**
 * Alarmes locales des prises (F10 v1.1) : elles sonnent même sans réseau, car elles sont programmées sur le téléphone
 * à partir du planning. Pour chaque horaire : un rappel une minute avant, puis l'alarme à l'heure.
 * Sans nom de médicament : l'écran verrouillé ne doit rien révéler.
 */

/** Canal Android de l'alarme : son de type « alarme », passe le mode Ne pas déranger. Un canal ne se modifie plus une fois créé. */
export const CHANNEL_ID = "dose-alarm-v2";
const LEGACY_CHANNEL_ID = "dose-alarms";
/** Canal du rappel « dans 1 minute ». */
export const PRE_CHANNEL_ID = "dose-pre-reminder";
export const CATEGORY = "dose_alarm";
/** Même alarme, sans le bouton « Rappeler » une fois les 3 reports utilisés. */
export const CATEGORY_FINAL = "dose_alarm_final";
export const ACTION_TAKEN = "taken";
export const ACTION_NOT_TAKEN = "not_taken";
export const ACTION_SNOOZE = "snooze";

const ALARM_PREFIX = "medtrack-dose-";
const PRE_PREFIX = "medtrack-pre-";
const SNOOZE_PREFIX = "medtrack-snooze-";
const OUR_PREFIXES = [ALARM_PREFIX, PRE_PREFIX, SNOOZE_PREFIX];
/** iOS garde au plus 64 notifications programmées ; chaque horaire en utilise 2 (rappel + alarme), il reste de la place pour les reports. */
const MAX_SLOTS = 28;
const PRE_REMINDER_MS = 60_000;

export type AlarmData = { kind: "dose"; scheduledAt: string; doseIds: string[]; snoozeCount: number };
type PreReminderData = { kind: "dose-pre"; scheduledAt: string; doseIds: string[] };

export const isAlarmData = (value: unknown): value is AlarmData =>
  typeof value === "object" && value !== null && (value as { kind?: unknown }).kind === "dose" && Array.isArray((value as { doseIds?: unknown }).doseIds);

const supported = Platform.OS !== "web";
let setupDone: Promise<void> | null = null;

/**
 * Crée un canal Android en essayant les configurations de la plus complète à la plus simple.
 * Certaines versions d'Android ou d'Expo Go refusent des options avancées (son de type alarme, passage du mode
 * Ne pas déranger, visibilité sur l'écran verrouillé) avec une erreur native : le rappel doit quand même exister.
 */
const createChannel = async (id: string, attempts: Notifications.NotificationChannelInput[]) => {
  for (const options of attempts) {
    try {
      await Notifications.setNotificationChannelAsync(id, options);
      return true;
    } catch {
      // Configuration refusée par l'appareil : on essaie la suivante, plus simple.
    }
  }
  return false;
};

const androidChannels = async () => {
  await Notifications.deleteNotificationChannelAsync(LEGACY_CHANNEL_ID).catch(() => undefined);
  const alarmBase = { name: "Alarme de prise", description: "Sonne à l’heure de vos prises de médicaments", importance: AndroidImportance.MAX };
  await createChannel(CHANNEL_ID, [
    {
      ...alarmBase, bypassDnd: true, enableVibrate: true, vibrationPattern: [0, 800, 400, 800, 400, 800, 400, 800],
      lockscreenVisibility: AndroidNotificationVisibility.PRIVATE, sound: "default",
      audioAttributes: { usage: AndroidAudioUsage.ALARM, contentType: AndroidAudioContentType.SONIFICATION, flags: { enforceAudibility: true, requestHardwareAudioVideoSynchronization: false } },
    },
    { ...alarmBase, enableVibrate: true, vibrationPattern: [0, 800, 400, 800, 400, 800, 400, 800], lockscreenVisibility: AndroidNotificationVisibility.PRIVATE, sound: "default" },
    { ...alarmBase, vibrationPattern: [0, 800, 400, 800], sound: "default" },
    alarmBase,
  ]);
  const preBase = { name: "Rappel avant la prise", description: "Prévient une minute avant l’heure de la prise", importance: AndroidImportance.HIGH };
  await createChannel(PRE_CHANNEL_ID, [
    { ...preBase, enableVibrate: true, vibrationPattern: [0, 250], lockscreenVisibility: AndroidNotificationVisibility.PRIVATE, sound: "default" },
    preBase,
  ]);
};

/**
 * Comportement au premier plan, canaux Android et boutons d'action. Sans effet si déjà fait.
 * Ne rejette jamais : une étape refusée par l'appareil n'empêche pas les rappels (son de notification standard).
 */
export const setupDoseAlarms = () => {
  if (!supported) return Promise.resolve();
  setupDone ??= (async () => {
    Notifications.setNotificationHandler({
      // App ouverte à l'heure de la prise : c'est l'écran d'alarme qui sonne, pas de bannière en plus.
      handleNotification: async (notification) => isAlarmData(notification.request.content.data)
        ? { shouldPlaySound: false, shouldSetBadge: false, shouldShowBanner: false, shouldShowList: true }
        : { shouldPlaySound: true, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true },
    });
    if (Platform.OS === "android") await androidChannels().catch(() => undefined);
    const taken = { identifier: ACTION_TAKEN, buttonTitle: "J’ai pris", options: { opensAppToForeground: true, isDestructive: false, isAuthenticationRequired: false } };
    const notTaken = { identifier: ACTION_NOT_TAKEN, buttonTitle: "Pas pris", options: { opensAppToForeground: true, isDestructive: false, isAuthenticationRequired: false } };
    const snooze = { identifier: ACTION_SNOOZE, buttonTitle: "Rappeler dans 10 min", options: { opensAppToForeground: false, isDestructive: false, isAuthenticationRequired: false } };
    // Sans boutons d'action, la notification reste utilisable : un appui ouvre la réponse.
    await Notifications.setNotificationCategoryAsync(CATEGORY, [taken, notTaken, snooze]).catch(() => undefined);
    await Notifications.setNotificationCategoryAsync(CATEGORY_FINAL, [taken, notTaken]).catch(() => undefined);
  })().catch(() => {
    // Inattendu : on autorisera un nouvel essai au prochain appel, sans erreur non rattrapée.
    setupDone = null;
  });
  return setupDone;
};

export type AlarmPermission = "granted" | "denied" | "undetermined" | "unsupported";

const permissionOf = (settings: Notifications.NotificationPermissionsStatus): AlarmPermission => {
  if (settings.granted || settings.ios?.status === IosAuthorizationStatus.PROVISIONAL) return "granted";
  return settings.canAskAgain ? "undetermined" : "denied";
};

export const getAlarmPermission = async (): Promise<AlarmPermission> => {
  if (!supported) return "unsupported";
  return permissionOf(await Notifications.getPermissionsAsync());
};

/** Android 13+ n'affiche la demande qu'après la création d'un canal : on prépare donc tout avant de demander. */
export const requestAlarmPermission = async (): Promise<AlarmPermission> => {
  if (!supported) return "unsupported";
  await setupDoseAlarms();
  return permissionOf(await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: false, allowSound: true } }));
};

const alarmContent = (data: AlarmData, count: number): Notifications.NotificationContentInput => ({
  title: data.snoozeCount ? "Rappel : c’est l’heure de votre traitement" : "C’est l’heure de votre traitement",
  body: count > 1 ? `${count} médicaments à prendre. Touchez pour répondre.` : "1 médicament à prendre. Touchez pour répondre.",
  data,
  sound: "default",
  categoryIdentifier: data.snoozeCount >= 3 ? CATEGORY_FINAL : CATEGORY,
  priority: Notifications.AndroidNotificationPriority.MAX,
  // iOS : passe au-dessus du mode Concentration si l'app y est autorisée (build de dev ; ignoré dans Expo Go).
  interruptionLevel: "timeSensitive",
  sticky: true,
  autoDismiss: false,
});

const preContent = (data: PreReminderData, localTime: string): Notifications.NotificationContentInput => ({
  title: "Dans 1 minute",
  body: `Préparez votre traitement de ${localTime}.`,
  data,
  sound: "default",
  priority: Notifications.AndroidNotificationPriority.HIGH,
  interruptionLevel: "timeSensitive",
});

const isOurs = (identifier: string) => OUR_PREFIXES.some((prefix) => identifier.startsWith(prefix));

/**
 * Reprogramme les alarmes à partir du planning : supprime les anciennes, programme les prochains horaires
 * où au moins une prise est en attente. Les rappels reportés en cours sont gardés tant qu'une de leurs prises attend.
 */
export const rescheduleDoseAlarms = async (doses: Dose[], now = Date.now()) => {
  if (!supported) return 0;
  await setupDoseAlarms();
  if ((await getAlarmPermission()) !== "granted") return 0;

  const pending = new Set(doses.filter((dose) => dose.status === "PENDING").map((dose) => dose.id));
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(scheduled.map((request) => {
    const data = request.content.data;
    const ours = isOurs(request.identifier);
    const stillUseful = request.identifier.startsWith(SNOOZE_PREFIX) && isAlarmData(data) && data.doseIds.some((id) => pending.has(id));
    return ours && !stillUseful ? Notifications.cancelScheduledNotificationAsync(request.identifier) : null;
  }));

  const slots = groupBySlot(doses.filter((dose) => dose.status === "PENDING" && new Date(dose.scheduledAt).getTime() > now)).slice(0, MAX_SLOTS);
  for (const slot of slots) {
    const doseIds = slot.doses.map((dose) => dose.id);
    const at = new Date(slot.scheduledAt).getTime();
    if (at - PRE_REMINDER_MS > now) {
      await Notifications.scheduleNotificationAsync({
        identifier: `${PRE_PREFIX}${at}`,
        content: preContent({ kind: "dose-pre", scheduledAt: slot.scheduledAt, doseIds }, slot.localTime),
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(at - PRE_REMINDER_MS), channelId: PRE_CHANNEL_ID },
      });
    }
    const data: AlarmData = { kind: "dose", scheduledAt: slot.scheduledAt, doseIds, snoozeCount: 0 };
    await Notifications.scheduleNotificationAsync({
      identifier: `${ALARM_PREFIX}${new Date(slot.scheduledAt).getTime()}`,
      content: alarmContent(data, slot.doses.length),
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(slot.scheduledAt), channelId: CHANNEL_ID },
    });
  }
  return slots.length;
};

/** « Rappeler dans 10 min » : nouvelle alarme locale, même sans réseau. Refusé après 3 reports. */
export const scheduleSnooze = async (data: AlarmData, minutes = 10, limit = 3) => {
  if (!supported || data.snoozeCount >= limit) return false;
  const next: AlarmData = { ...data, snoozeCount: data.snoozeCount + 1 };
  await Notifications.scheduleNotificationAsync({
    identifier: `${SNOOZE_PREFIX}${new Date(data.scheduledAt).getTime()}`,
    content: alarmContent(next, data.doseIds.length),
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: minutes * 60, channelId: CHANNEL_ID },
  });
  return true;
};

export const cancelAllDoseAlarms = async () => {
  if (!supported) return;
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(scheduled
    .filter((request) => isOurs(request.identifier))
    .map((request) => Notifications.cancelScheduledNotificationAsync(request.identifier)));
};
