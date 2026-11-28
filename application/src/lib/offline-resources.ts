import { cachedGet } from "./offline-store";

/**
 * Lectures gardées sur le téléphone pour l'usage hors connexion. Les écrans et le préchargement utilisent
 * exactement les mêmes chemins : c'est la clé de la copie locale.
 */
export const resourcePaths = {
  medicalRecord: (patientId: string) => `patients/${patientId}/medical-record`,
  adherence: (patientId: string) => `patients/${patientId}/adherence?days=30`,
  prescriptions: (patientId: string) => `patients/${patientId}/prescriptions`,
  sideEffects: (patientId: string) => `patients/${patientId}/side-effects`,
  otherIntakes: (patientId: string) => `patients/${patientId}/other-intakes`,
  hivLabs: (patientId: string) => `patients/${patientId}/hiv-labs`,
  appointments: (patientId: string) => `patients/${patientId}/appointments`,
  consents: () => "patients/me/consents",
  careTeam: () => "patients/me/care-team",
} as const;

/**
 * Préchargement après une synchronisation réussie : tout ce que le patient peut consulter est copié localement,
 * même les écrans qu'il n'a pas encore ouverts. Silencieux : un échec laisse la copie précédente.
 */
export const warmOfflineCache = (patientId: string) => Promise.allSettled([
  cachedGet(resourcePaths.medicalRecord(patientId)),
  cachedGet(resourcePaths.adherence(patientId)),
  cachedGet(resourcePaths.prescriptions(patientId)),
  cachedGet(resourcePaths.sideEffects(patientId)),
  cachedGet(resourcePaths.otherIntakes(patientId)),
  cachedGet(resourcePaths.hivLabs(patientId)),
  cachedGet(resourcePaths.appointments(patientId)),
  cachedGet(resourcePaths.consents()),
  cachedGet(resourcePaths.careTeam()),
]);
