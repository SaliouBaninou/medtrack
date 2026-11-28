import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { ApiError } from "./api";
import { rescheduleDoseAlarms } from "./dose-alarms";
import { updateDoseBadge } from "./dose-badge";
import { fetchPlanning, type PlanningResult } from "./doses";

/**
 * Planning du patient, rechargé à chaque retour sur l'écran. Chaque chargement met aussi à jour
 * le badge de l'onglet « Traitement » et les alarmes programmées sur le téléphone.
 */
export function usePlanning() {
  const [planning, setPlanning] = useState<PlanningResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loaded = useRef(false);

  const reload = useCallback(async (mode: "initial" | "refresh" | "silent" = "initial") => {
    if (mode === "refresh") setRefreshing(true);
    else if (mode === "initial") setLoading(true);
    setError(null);
    try {
      const data = await fetchPlanning();
      setPlanning(data);
      loaded.current = true;
      updateDoseBadge(data.doses);
      void rescheduleDoseAlarms(data.doses).catch(() => undefined);
    } catch (cause) {
      setError(cause instanceof ApiError && cause.status === 404 && !cause.code
        ? "Le serveur MedTrack est injoignable. Vérifiez votre connexion et réessayez."
        : cause instanceof Error ? cause.message : "Impossible de charger votre traitement.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Au retour sur l'écran, rechargement discret : on garde l'affichage précédent pendant la requête.
  useFocusEffect(useCallback(() => { void reload(loaded.current ? "silent" : "initial"); }, [reload]));

  return { planning, loading, refreshing, error, reload };
}

/** Date du jour (AAAA-MM-JJ) dans le fuseau du patient. */
export const todayIn = (timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export const dayLabel = (date: string, options: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long" }) =>
  new Intl.DateTimeFormat("fr-FR", { ...options, timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));

/** « dans 2 h 15 », « dans 12 min », « il y a 20 min ». */
export const relativeTime = (iso: string, now = Date.now()) => {
  const minutes = Math.round((new Date(iso).getTime() - now) / 60_000);
  const abs = Math.abs(minutes);
  const text = abs < 60 ? `${abs} min` : `${Math.floor(abs / 60)} h${abs % 60 ? ` ${String(abs % 60).padStart(2, "0")}` : ""}`;
  if (abs < 1) return "maintenant";
  return minutes > 0 ? `dans ${text}` : `il y a ${text}`;
};

/** Heure courante, rafraîchie chaque minute (compte à rebours, prises qui deviennent répondables). */
export function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}
