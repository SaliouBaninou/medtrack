import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { cachedGet } from "./offline-store";
import { resourcePaths } from "./offline-resources";
import { getMyPatientId } from "./doses";
import type { DaySummary, HomeInsights, OtherIntakeSummary, Prescription, SideEffectNote } from "./home-insights.rules";

export * from "./home-insights.rules";

/** Données complémentaires de l'accueil, chargées à chaque retour sur l'onglet. Hors connexion, chaque bloc reste masqué. */
export function useHomeInsights() {
  const [insights, setInsights] = useState<HomeInsights>({ weekRate: null, daily: [], prescriptions: null, notes: [], otherIntakes: [] });
  useFocusEffect(useCallback(() => {
    let current = true;
    void getMyPatientId().then((id) => Promise.allSettled([
      cachedGet<{ week: { rate: number | null }; daily: DaySummary[] }>(resourcePaths.adherence(id)).then((result) => result.data),
      cachedGet<{ prescriptions: Prescription[] }>(resourcePaths.prescriptions(id)).then((result) => result.data),
      cachedGet<{ reports: SideEffectNote[] }>(resourcePaths.sideEffects(id)).then((result) => result.data),
      cachedGet<{ intakes: OtherIntakeSummary[] }>(resourcePaths.otherIntakes(id)).then((result) => result.data),
    ])).then(([adherence, prescriptions, reports, intakes]) => {
      if (!current) return;
      setInsights((previous) => ({
        weekRate: adherence.status === "fulfilled" ? adherence.value.week.rate : previous.weekRate,
        daily: adherence.status === "fulfilled" ? adherence.value.daily : previous.daily,
        prescriptions: prescriptions.status === "fulfilled" ? prescriptions.value.prescriptions : previous.prescriptions,
        notes: reports.status === "fulfilled" ? reports.value.reports : previous.notes,
        otherIntakes: intakes.status === "fulfilled" ? intakes.value.intakes.filter((intake) => !intake.stoppedOn) : previous.otherIntakes,
      }));
    }).catch(() => undefined);
    return () => { current = false; };
  }, []));
  return insights;
}

