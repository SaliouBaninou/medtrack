import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { getAlarmPermission, PRE_CHANNEL_ID, setupDoseAlarms } from "./dose-alarms";

/** Rendez-vous du patient (lecture seule) : planifiés par son médecin ou son psychologue. */
export type Appointment = {
  id: string;
  type: "CONSULTATION" | "FOLLOW_UP" | "LAB_TEST" | "TREATMENT_RENEWAL" | "PSYCHOLOGICAL" | "OTHER";
  scheduledAt: string;
  durationMinutes: number;
  location: string | null;
  status: "SCHEDULED" | "COMPLETED" | "MISSED" | "CANCELLED";
  professionalName: string;
};

export const APPOINTMENT_LABELS: Record<Appointment["type"], string> = {
  CONSULTATION: "Consultation", FOLLOW_UP: "Contrôle de suivi", LAB_TEST: "Bilan biologique",
  TREATMENT_RENEWAL: "Renouvellement du traitement", PSYCHOLOGICAL: "Séance avec votre psychologue", OTHER: "Rendez-vous",
};

export const upcomingAppointments = (items: Appointment[], now = Date.now()) =>
  items.filter((item) => item.status === "SCHEDULED" && new Date(item.scheduledAt).getTime() > now)
    .sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());

export const APPOINTMENT_PREFIX = "appt-";
const supported = Platform.OS !== "web";
const HOUR = 3_600_000;
const time = (date: Date) => new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" }).format(date);

/**
 * Rappels locaux : la veille à 18 h et 2 h avant. Le texte reste neutre (ni type, ni lieu, ni professionnel) :
 * il s'affiche sur l'écran verrouillé et ne doit rien révéler du suivi.
 */
export const rescheduleAppointmentReminders = async (items: Appointment[], now = Date.now()) => {
  if (!supported) return 0;
  await setupDoseAlarms();
  if ((await getAlarmPermission()) !== "granted") return 0;
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(scheduled.filter((request) => request.identifier.startsWith(APPOINTMENT_PREFIX)).map((request) => Notifications.cancelScheduledNotificationAsync(request.identifier)));
  let count = 0;
  for (const item of upcomingAppointments(items, now).slice(0, 20)) {
    const at = new Date(item.scheduledAt);
    const eve = new Date(at); eve.setDate(eve.getDate() - 1); eve.setHours(18, 0, 0, 0);
    const reminders = [
      { id: `${APPOINTMENT_PREFIX}${item.id}-eve`, date: eve, body: `Vous avez un rendez-vous demain à ${time(at)}.` },
      { id: `${APPOINTMENT_PREFIX}${item.id}-2h`, date: new Date(at.getTime() - 2 * HOUR), body: `Votre rendez-vous est à ${time(at)}.` },
    ];
    for (const reminder of reminders) {
      if (reminder.date.getTime() <= now) continue;
      await Notifications.scheduleNotificationAsync({
        identifier: reminder.id,
        content: { title: "Rappel de rendez-vous", body: reminder.body, data: { kind: "appointment", appointmentId: item.id }, sound: "default" },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: reminder.date, channelId: PRE_CHANNEL_ID },
      });
      count += 1;
    }
  }
  return count;
};

export const cancelAppointmentReminders = async () => {
  if (!supported) return;
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(scheduled.filter((request) => request.identifier.startsWith(APPOINTMENT_PREFIX)).map((request) => Notifications.cancelScheduledNotificationAsync(request.identifier)));
};
