/**
 * Formatage commun (P3) : une seule façon d'afficher dates et erreurs dans l'espace web.
 * Une date simple « AAAA-MM-JJ » (naissance, début de traitement…) est lue à midi UTC et affichée en UTC :
 * elle ne recule jamais d'un jour selon le fuseau du navigateur. Un horodatage complet s'affiche à l'heure locale.
 */

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

type DateStyle = "long" | "medium" | "short"

/** Date lisible ; `fallback` si la valeur est vide ou invalide. */
export function formatDate(value: string | Date | null | undefined, fallback = "—", dateStyle: DateStyle = "medium"): string {
  if (!value) return fallback
  if (typeof value === "string" && DATE_ONLY.test(value)) {
    return new Intl.DateTimeFormat("fr-FR", { dateStyle, timeZone: "UTC" }).format(new Date(`${value}T12:00:00Z`))
  }
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? fallback : new Intl.DateTimeFormat("fr-FR", { dateStyle }).format(date)
}

/** Date et heure locales (horodatages uniquement). */
export function formatDateTime(value: string | Date | null | undefined, fallback = "—"): string {
  if (!value) return fallback
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? fallback : new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(date)
}

/** Message d'erreur à montrer à l'utilisateur (celui du serveur quand il existe). */
export const errorText = (error: unknown, fallback = "Une erreur est survenue. Réessayez.") => error instanceof Error && error.message ? error.message : fallback
