import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"

export type AuditOutcome = "SUCCESS" | "DENIED"

export interface AuditLogEntry {
  id: string
  action: string
  entityType: string
  entityId: string | null
  outcome: AuditOutcome
  reason: string | null
  ip: string | null
  metadata: { route?: string; source?: string; email?: string | null; [key: string]: unknown } | null
  createdAt: string
  actorRole: string | null
  actorName: string | null
  actorEmail: string | null
  patientId: string | null
  patientName: string | null
}

export interface AuditFilters { outcome?: AuditOutcome; action?: string; page: number }

export function useAuditLogs(filters: AuditFilters) {
  const params = new URLSearchParams({ page: String(filters.page), limit: "50" })
  if (filters.outcome) params.set("outcome", filters.outcome)
  if (filters.action) params.set("action", filters.action)
  return useQuery({
    queryKey: ["audit-logs", filters],
    queryFn: () => api.get<{ success: boolean; logs: AuditLogEntry[]; total: number; page: number; limit: number }>(`/audit-logs?${params}`),
    placeholderData: keepPreviousData,
  })
}

/** Libellés des actions tracées (F32). */
export const auditActionLabels: Record<string, string> = {
  SIGN_IN: "Connexion",
  READ: "Consultation",
  CREATE: "Création",
  UPDATE: "Modification",
  DELETE: "Suppression",
  REVIEW: "Examen",
  ACKNOWLEDGE: "Prise en charge",
  RESOLVE: "Clôture",
  EXPORT: "Export des données",
  ACCOUNT_DELETED: "Suppression du compte",
  CONSENT_GRANTED: "Consentement donné",
  CONSENT_REVOKED: "Consentement retiré",
  PATIENT_ACCESS: "Accès à un patient",
  ROLE_CHECK: "Accès à une fonction",
}

export const auditEntityLabels: Record<string, string> = {
  MEDICAL_RECORD: "dossier médical",
  PRESCRIPTION: "ordonnances",
  DOSE_PLANNING: "planning des prises",
  ADHERENCE: "observance",
  SIDE_EFFECTS: "effets indésirables",
  OTHER_INTAKES: "prises déclarées en plus",
  HIV_LABS: "biologie VIH (charge virale, CD4)",
  OTHER_INTAKE: "prise déclarée en plus",
  SIDE_EFFECT: "effet indésirable",
  ALERTS: "alertes",
  ALERT: "alerte",
  CONSENT: "consentement",
  PATIENT_DATA: "données personnelles",
  PATIENT: "patient",
  SESSION: "session",
}

/** Motifs de refus, compréhensibles par l'administrateur. */
export const auditReasonLabels: Record<string, string> = {
  PATIENT_NOT_FOUND: "Patient inexistant",
  ROLE_NOT_ALLOWED: "Rôle non autorisé",
  NOT_OWNER: "Pas son propre dossier",
  NO_PROFILE: "Profil professionnel absent",
  INACTIVE_PROFILE: "Profil désactivé",
  OTHER_ETABLISSEMENT: "Autre établissement",
  NOT_FOLLOWING_DOCTOR: "Médecin qui ne suit pas ce patient",
  NOT_ASSIGNED: "Stagiaire non affecté",
  FORBIDDEN: "Action interdite",
  INVALID_EMAIL_OR_PASSWORD: "Identifiants incorrects",
  INVALID_OTP: "Code de vérification incorrect",
  BANNED_USER: "Compte suspendu",
  EMAIL_NOT_VERIFIED: "E-mail non vérifié",
}

export const roleLabels: Record<string, string> = { patient: "Patient", medecin: "Médecin", stagiaire: "Stagiaire", admin: "Administrateur", superadmin: "Superadmin" }
