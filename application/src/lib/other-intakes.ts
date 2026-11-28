import { getApi, patchApi, postApi } from "./api";
import { getMyPatientId } from "./doses";
import { cachedGet } from "./offline-store";
import { resourcePaths } from "./offline-resources";

/** Ce que le patient prend en plus de ses ordonnances : plantes, médicaments sans ordonnance, compléments, alcool. */
export type IntakeCategory = "PLANT" | "SELF_MEDICATION" | "SUPPLEMENT" | "ALCOHOL" | "OTHER";
export type IntakeFrequency = "DAILY" | "WEEKLY" | "OCCASIONAL";

export type OtherIntake = {
  id: string; category: IntakeCategory; name: string; frequency: IntakeFrequency; details: string | null;
  startedOn: string | null; stoppedOn: string | null; createdAt: string; recognizedAs: string | null;
  declaredByPatient: boolean; attention: boolean;
};
export type IntakeSuggestion = { label: string; detail: string | null; ingredientId: string | null; medicationId: string | null };
type IntakesResponse = { intakes: OtherIntake[]; analysis: { attention: boolean; message: string | null } };

export const categoryLabels: Record<IntakeCategory, string> = {
  PLANT: "Plante, tisane", SELF_MEDICATION: "Médicament sans ordonnance", SUPPLEMENT: "Complément, vitamines", ALCOHOL: "Alcool", OTHER: "Autre",
};
export const categoryHints: Record<IntakeCategory, string> = {
  PLANT: "Plante, tisane, décoction, remède traditionnel…",
  SELF_MEDICATION: "Médicament acheté sans ordonnance : antidouleur, antipaludique…",
  SUPPLEMENT: "Fer, vitamines, zinc, produit « fortifiant »…",
  ALCOHOL: "Bière, vin, vin de palme, malamba, alcool fort…",
  OTHER: "Tout autre produit que vous prenez régulièrement",
};
export const frequencyLabels: Record<IntakeFrequency, string> = { DAILY: "Tous les jours", WEEKLY: "Chaque semaine", OCCASIONAL: "De temps en temps" };

/** Liste gardée sur le téléphone : consultable hors connexion. */
export const fetchOtherIntakes = async () => {
  const patientId = await getMyPatientId();
  return cachedGet<IntakesResponse>(resourcePaths.otherIntakes(patientId));
};

export const fetchSuggestions = async (category: IntakeCategory, q: string) =>
  (await getApi<{ suggestions: IntakeSuggestion[] }>(`other-intakes/suggestions?category=${category}&q=${encodeURIComponent(q)}`)).suggestions;

export const declareIntake = async (body: { category: IntakeCategory; name: string; frequency: IntakeFrequency; details?: string; ingredientId?: string | null; medicationId?: string | null }) => {
  const patientId = await getMyPatientId();
  return postApi<{ success: boolean; message: string; attention: boolean; recognized: boolean }>(`patients/${patientId}/other-intakes`, body);
};

export const stopIntake = async (intakeId: string) => {
  const patientId = await getMyPatientId();
  return patchApi<{ success: boolean; message: string }>(`patients/${patientId}/other-intakes/${intakeId}`, { stopped: true });
};
