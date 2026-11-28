import { Platform } from "react-native";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { getApi, postApi, putApi } from "./api";
import { cachedGet } from "./offline-store";
import { resourcePaths } from "./offline-resources";

/** Mot à saisir pour confirmer la suppression du compte (vérifié aussi par le serveur). */
export const DELETION_CONFIRMATION = "SUPPRIMER";

/** Suppression du compte : le serveur anonymise le profil, arrête les traitements et ferme toutes les sessions. */
export const deleteMyAccount = (confirmation: string) =>
  postApi<{ message: string }>("patients/me/delete-account", { confirmation });

/** Consentements du patient (F39) : suivi médical obligatoire ; études anonymisées et assistant d’IA de l’équipe soignante facultatifs et révocables. */
export type ConsentText = { title: string; required: boolean; body: string };
export type ConsentTexts = { version: string; texts: { CARE: ConsentText; RESEARCH: ConsentText; AI_ASSIST?: ConsentText } };
export type ConsentStatus = { granted: boolean; version: string; at: string } | null;
export type ConsentState = ConsentTexts & { care: ConsentStatus; research: ConsentStatus; aiAssist?: ConsentStatus; careRequired: boolean; outdated: boolean };

export const fetchConsentTexts = () => getApi<ConsentTexts>("consents/current");
/** État des consentements ; hors connexion, la dernière copie enregistrée sur le téléphone. */
export const fetchMyConsents = () => cachedGet<ConsentState>(resourcePaths.consents()).then((result) => result.data);

/** Enregistre un choix sur le texte affiché (`version`) ; le serveur refuse un texte périmé (CONSENT_VERSION_OUTDATED). */
export const saveConsents = (choice: { version: string; care?: true; research?: boolean; aiAssist?: boolean }) =>
  putApi<Omit<ConsentState, "texts"> & { message: string }>("patients/me/consents", choice);

/**
 * Export de toutes les données du patient : fichier JSON écrit dans le cache puis proposé au partage
 * (Fichiers, e-mail, AirDrop…). Renvoie false si le partage n'est pas disponible (web).
 */
export async function exportMyData(): Promise<boolean> {
  const data = await getApi<Record<string, unknown>>("patients/me/export");
  if (Platform.OS === "web" || !(await Sharing.isAvailableAsync())) return false;
  const file = new File(Paths.cache, `medtrack-mes-donnees-${new Date().toISOString().slice(0, 10)}.json`);
  if (file.exists) file.delete();
  file.create();
  await file.write(JSON.stringify(data, null, 2));
  await Sharing.shareAsync(file.uri, { mimeType: "application/json", UTI: "public.json", dialogTitle: "Exporter mes données MedTrack" });
  return true;
}
