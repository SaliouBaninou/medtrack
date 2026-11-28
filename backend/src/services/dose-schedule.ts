import type { Schedule } from "../zod-schema/prescriptions.js";

/**
 * Génération des prises (F08 v1.1), sans accès base.
 * Les heures de l'ordonnance sont des heures locales du patient ; les prises sont stockées en UTC avec le fuseau utilisé.
 */

/** Valeurs par défaut du cahier v1.1, à valider par l'équipe médicale (configurables par établissement plus tard). */
export const DOSE_HORIZON_DAYS = 14;
export const DOSE_RESPONSE_MAX_MINUTES = 12 * 60;
export const DOSE_LATE_TOLERANCE_MINUTES = 30;
export const DEFAULT_TIME_ZONE = process.env.DEFAULT_TIME_ZONE || "Africa/Dakar";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const formatters = new Map<string, Intl.DateTimeFormat>();
const formatter = (timeZone: string) => {
  let value = formatters.get(timeZone);
  if (!value) {
    value = new Intl.DateTimeFormat("en-US", {
      timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    formatters.set(timeZone, value);
  }
  return value;
};

export const isValidTimeZone = (timeZone: string) => {
  try { formatter(timeZone); return true; } catch { return false; }
};

/** Date et heure murales d'un instant dans un fuseau. */
const wallClock = (instant: Date, timeZone: string) => {
  const parts = Object.fromEntries(formatter(timeZone).formatToParts(instant).map((part) => [part.type, part.value]));
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day), hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second) };
};

/** Décalage du fuseau par rapport à UTC à cet instant, en minutes (Paris l'été : +120). */
const offsetMinutes = (instant: Date, timeZone: string) => {
  const w = wallClock(instant, timeZone);
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / MINUTE);
};

/**
 * Instant UTC d'une heure locale. Une heure qui n'existe pas (passage à l'heure d'été) est décalée vers l'avant ;
 * une heure qui existe deux fois (passage à l'heure d'hiver) prend la seconde occurrence.
 */
export const zonedTimeToUtc = (localDate: string, localTime: string, timeZone: string) => {
  const [year, month, day] = localDate.split("-").map(Number) as [number, number, number];
  const [hour, minute] = localTime.split(":").map(Number) as [number, number];
  const naive = Date.UTC(year, month - 1, day, hour, minute);
  const first = naive - offsetMinutes(new Date(naive), timeZone) * MINUTE;
  return new Date(naive - offsetMinutes(new Date(first), timeZone) * MINUTE);
};

const pad = (value: number) => String(value).padStart(2, "0");

/** Date locale (AAAA-MM-JJ) d'un instant dans un fuseau. */
export const localDateOf = (instant: Date, timeZone: string) => {
  const w = wallClock(instant, timeZone);
  return `${w.year}-${pad(w.month)}-${pad(w.day)}`;
};

const toEpochDay = (date: string) => {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return Date.UTC(year, month - 1, day) / DAY;
};
const fromEpochDay = (epochDay: number) => new Date(epochDay * DAY).toISOString().slice(0, 10);

export const addDays = (date: string, days: number) => fromEpochDay(toEpochDay(date) + days);
const daysBetween = (from: string, to: string) => toEpochDay(to) - toEpochDay(from);
/** 1 = lundi … 7 = dimanche, comme dans le planning WEEKLY. */
const isoWeekday = (date: string) => ((new Date(toEpochDay(date) * DAY).getUTCDay() + 6) % 7) + 1;

/** Le planning prévoit-il des prises ce jour-là ? Un planning INTERVAL compte à partir du début de l'ordonnance. */
export const occursOn = (schedule: Schedule, date: string, anchorDate: string) => {
  if (schedule.type === "WEEKLY") return schedule.days.includes(isoWeekday(date));
  if (schedule.type === "INTERVAL") {
    const diff = daysBetween(anchorDate, date);
    return diff >= 0 && diff % schedule.everyDays === 0;
  }
  return true;
};

export type PlanItem = { id: string; medicationId: string; schedule: Schedule; validFrom: Date };

export type PlanInput = {
  prescription: { startDate: string; endDate: string | null };
  items: PlanItem[];
  timeZone: string;
  now: Date;
  horizonDays?: number;
  responseMaxMinutes?: number;
};

export type DesiredDose = {
  prescriptionItemId: string;
  medicationId: string;
  scheduledAt: Date;
  localDate: string;
  localTime: string;
  timeZone: string;
  /** Sans réponse à cette heure, la prise passe en MISSED : prise suivante du même médicament, au plus 12 h après. */
  responseDeadlineAt: Date;
};

export const doseKey = (dose: { prescriptionItemId: string; scheduledAt: Date }) => `${dose.prescriptionItemId}@${dose.scheduledAt.toISOString()}`;

/**
 * Prises à venir d'une ordonnance active, sur la fenêtre glissante [aujourd'hui, aujourd'hui + horizon[ en heure locale.
 * Seules les prises postérieures à `now` et à l'entrée en vigueur de leur ligne sont produites : rien n'est créé dans le passé.
 */
export const planDoses = ({ prescription, items, timeZone, now, horizonDays = DOSE_HORIZON_DAYS, responseMaxMinutes = DOSE_RESPONSE_MAX_MINUTES }: PlanInput): DesiredDose[] => {
  const today = localDateOf(now, timeZone);
  const first = prescription.startDate > today ? prescription.startDate : today;
  const windowEnd = addDays(today, horizonDays - 1);
  // Un jour de plus, seulement pour connaître la prise suivante de la dernière prise de la fenêtre.
  const lookAhead = addDays(windowEnd, 1);
  const last = prescription.endDate && prescription.endDate < lookAhead ? prescription.endDate : lookAhead;
  const doses: DesiredDose[] = [];

  for (const item of items) {
    const occurrences: { localDate: string; localTime: string; scheduledAt: Date }[] = [];
    for (let date = first; date <= last; date = addDays(date, 1)) {
      if (!occursOn(item.schedule, date, prescription.startDate)) continue;
      for (const time of item.schedule.times) occurrences.push({ localDate: date, localTime: time, scheduledAt: zonedTimeToUtc(date, time, timeZone) });
    }
    occurrences.sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime());

    occurrences.forEach((occurrence, index) => {
      if (occurrence.localDate > windowEnd) return;
      if (occurrence.scheduledAt <= now || occurrence.scheduledAt < item.validFrom) return;
      const cap = occurrence.scheduledAt.getTime() + responseMaxMinutes * MINUTE;
      const next = occurrences[index + 1]?.scheduledAt.getTime();
      doses.push({
        prescriptionItemId: item.id,
        medicationId: item.medicationId,
        ...occurrence,
        timeZone,
        responseDeadlineAt: new Date(next !== undefined && next < cap ? next : cap),
      });
    });
  }
  return doses.sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime());
};

export type ExistingDose = { id: string; prescriptionItemId: string; scheduledAt: Date; status: string };

/** Prises futures encore en attente qui ne correspondent plus à l'ordonnance (ligne modifiée, pause, arrêt, dates changées). */
export const dosesToCancel = (existing: ExistingDose[], desired: DesiredDose[], now: Date) => {
  const wanted = new Set(desired.map(doseKey));
  return existing.filter((dose) => dose.status === "PENDING" && dose.scheduledAt > now && !wanted.has(doseKey(dose)));
};
