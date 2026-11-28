/** Rôles d'un compte : Better Auth les stocke dans une chaîne séparée par des virgules (ex. "admin,medecin"). */
export function getRoles(role?: string | null): string[] {
  return String(role ?? "").split(",").map((value) => value.trim()).filter(Boolean)
}

/**
 * Espace d'arrivée après connexion, du rôle le plus large au plus restreint.
 * Un compte sans rôle est traité comme un patient (même règle que le backend) : il n'a pas d'espace web.
 */
export function getDashboardPath(role?: string | null): string {
  const roles = getRoles(role)
  if (roles.includes("superadmin") || roles.includes("admin")) return "/admin"
  if (roles.includes("medecin")) return "/medecin"
  if (roles.includes("stagiaire")) return "/stagiaire"
  if (roles.includes("psychologue")) return "/psychologue"
  return "/"
}
