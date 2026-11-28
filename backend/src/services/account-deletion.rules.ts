/**
 * Suppression du compte patient (cahier des charges : « la suppression du compte déclenche l'anonymisation
 * des données conservées pour les obligations légales et les études »). Fonctions pures, sans accès à la base.
 *
 * Rien n'est supprimé physiquement : les données de santé (dossier, ordonnances, prises, effets déclarés) restent
 * pour l'établissement et les études, mais tout ce qui identifie la personne est remplacé.
 */

/** Mot à saisir par le patient pour confirmer : l'action est irréversible. */
export const DELETION_CONFIRMATION = "SUPPRIMER";
export const ANONYMIZED_NAME = "Patient anonymisé";
const REDACTED = "—";

type PatientIdentity = { dateOfBirth: string; placeOfBirth: string; residence: string; phone: string; situation: string; profession: string; gender: string };

/**
 * Profil patient anonymisé : seuls le sexe et l'année de naissance (ramenée au 1er janvier) restent, utiles aux études
 * par tranche d'âge. Lieu de naissance, résidence, téléphone, situation familiale et profession sont effacés.
 */
export const anonymizedPatientValues = (profile: Pick<PatientIdentity, "dateOfBirth" | "gender">, now: Date) => ({
  dateOfBirth: `${profile.dateOfBirth.slice(0, 4)}-01-01`,
  placeOfBirth: REDACTED,
  residence: REDACTED,
  phone: REDACTED,
  situation: REDACTED,
  profession: REDACTED,
  gender: profile.gender,
  // Le numéro de dossier papier permettrait de réidentifier le patient ; le code MedTrack, pseudonyme, est conservé.
  fileNumber: null,
  anonymizedAt: now,
  updated_at: now,
});

/**
 * Compte de connexion anonymisé et bloqué. L'adresse d'origine est libérée (le patient pourra se réinscrire) ;
 * l'adresse de remplacement utilise le domaine réservé `.invalid`, qui ne peut recevoir aucun e-mail.
 */
export const anonymizedUserValues = (userId: string, now: Date) => ({
  name: ANONYMIZED_NAME,
  email: `anonymise-${userId.toLowerCase()}@medtrack.invalid`,
  image: null,
  emailVerified: false,
  banned: true,
  banReason: "Compte supprimé à la demande du patient.",
  banExpires: null,
  updatedAt: now,
});

/** Ordonnances encore en cours : elles sont arrêtées, ce qui annule les prises à venir et coupe les rappels. */
export const STOPPABLE_PRESCRIPTION_STATUSES = ["DRAFT", "ACTIVE", "PAUSED"] as const;
export const STOP_REASON = "Compte patient supprimé.";
