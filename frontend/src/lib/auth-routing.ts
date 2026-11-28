export function getDashboardPath(role?: string | null): string {
  if (role === "admin" || role === "superadmin" || !role) return "/admin"
  if (role === "medecin") return "/medecin"
  if (role === "stagiaire") return "/stagiaire"
  return "/"
}
