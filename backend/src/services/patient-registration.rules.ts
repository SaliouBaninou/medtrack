/**
 * Patient enregistré par son médecin (P2.2), sans accès base.
 * Un patient sans e-mail reçoit une adresse technique non routable : son compte existe (le profil patient l'exige)
 * mais il ne peut pas se connecter. Ajouter plus tard une vraie adresse lui envoie une invitation.
 */

export const PLACEHOLDER_EMAIL_DOMAIN = "patients.medtrack.invalid";

/** `.invalid` est réservé (RFC 2606) : aucun e-mail ne peut y être délivré. */
export const placeholderEmail = (id: string) => `sans-email+${id}@${PLACEHOLDER_EMAIL_DOMAIN}`;

export const isPlaceholderEmail = (email: string | null | undefined) =>
  typeof email === "string" && email.toLowerCase().endsWith(`@${PLACEHOLDER_EMAIL_DOMAIN}`);

/** Accès à l'application : actif (mot de passe choisi ou connexion Google), invitation en attente, ou pas d'e-mail. */
export type AppAccess = "ACTIVE" | "INVITED" | "NO_EMAIL";

export const appAccessStatus = (email: string, hasSignInMethod: boolean): AppAccess =>
  hasSignInMethod ? "ACTIVE" : isPlaceholderEmail(email) ? "NO_EMAIL" : "INVITED";
