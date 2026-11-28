import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"
import type { VirologyStatistics, ViralLoadStatus } from "@/hooks/use-hiv-labs"

export type Severity = "LOW" | "MEDIUM" | "HIGH"
export type AlertStatus = "OPEN" | "ACKNOWLEDGED" | "RESOLVED"
export type AlertType = "CONSECUTIVE_MISSED" | "LOW_ADHERENCE" | "SIDE_EFFECT" | "INTERACTION" | "VIROLOGICAL" | "LOW_CD4" | "MISSED_APPOINTMENT"

export interface Alert {
  id: string
  patientId: string
  patientName?: string
  type: AlertType
  severity: Severity
  status: AlertStatus
  title: string
  message: string
  sideEffectReportId: string | null
  createdAt: string
  acknowledgedAt: string | null
  resolvedAt: string | null
  resolutionNote: string | null
}

export interface AdherenceSummary {
  evaluated: number
  taken: number
  takenLate: number
  notTaken: number
  missed: number
  pending: number
  rate: number | null
  onTimeRate: number | null
}

export interface Adherence {
  days: number
  week: AdherenceSummary
  period: AdherenceSummary
  streak: number
  daily: (AdherenceSummary & { date: string })[]
  reasons: { code: string; count: number }[]
  /** Assiduité aux rendez-vous sur la période : critère distinct des prises. */
  appointments?: { completed: number; missed: number; next: { scheduledAt: string; type: string } | null }
}

export interface SideEffectReport {
  id: string
  patientId: string
  patientName?: string
  description: string
  severity: "MILD" | "MODERATE" | "SEVERE"
  status: "NEW" | "REVIEWED"
  startedOn: string | null
  medicationName: string | null
  reviewerName?: string | null
  doctorNote: string | null
  reviewedAt: string | null
  createdAt: string
}

export interface DashboardPatient {
  id: string
  name: string
  email: string
  adherence7: number | null
  evaluated7: number
  adherence30: number | null
  evaluated30: number
  lastResponseAt: string | null
  activeTreatments: number
  activeAlerts: number
  highestSeverity: Severity | null
  /** Ligne ARV en vigueur, null si aucun traitement antirétroviral enregistré. */
  arvLine: number | null
  /** Dernière charge virale, null si aucune. */
  viralLoad: { status: ViralLoadStatus | null; value: number | null; sampledOn: string | null; overdue: boolean; failureSuspected: boolean } | null
}

export interface LineStatistics {
  patientsOnArv: number
  byLine: Record<"1" | "2" | "3", number>
  changedPatients: number
  reasons: { reason: string; count: number }[]
}

export interface Dashboard {
  kpis: { patients: number; treated: number; activeAlerts: number; highAlerts: number; newSideEffects: number; adherence7: number | null; appointments?: { upcoming7: number; toClose: number; missed30: number } }
  lines: LineStatistics
  virology: VirologyStatistics
  patients: DashboardPatient[]
  alerts: Alert[]
  sideEffects: SideEffectReport[]
  /** Patients sortis du suivi (transfert, arrêt, décès) : exclus des indicateurs, seulement comptés. */
  outOfCare?: number
  /** Brouillons d'ordonnance à valider. */
  drafts?: { id: string; patientId: string; patientName: string; createdAt: string; renewedFromId: string | null }[]
  /** Suggestions « perdu de vue » (OMS : > 28 jours après un rendez-vous manqué, sans contact). */
  ltfu?: { patientId: string; patientName: string; missedAt: string; days: number }[]
}

/** Libellés des motifs de non-prise (codes stables du cahier v1.1). */
export const reasonLabels: Record<string, string> = {
  FORGOT: "Oubli",
  SIDE_EFFECT: "Effet indésirable",
  FEELS_BETTER: "Se sent mieux",
  FEELS_WORSE: "Se sent moins bien",
  FEAR_SIDE_EFFECTS: "Peur des effets indésirables",
  OUT_OF_STOCK: "Plus de médicament",
  NO_ACCESS: "Pas d’accès à la pharmacie",
  SCHEDULE_HARD: "Horaire difficile",
  COST: "Coût",
  VOLUNTARY_STOP: "Arrêt volontaire",
  OTHER: "Autre",
}

export const severityLabels: Record<Severity, string> = { HIGH: "Grave", MEDIUM: "Modérée", LOW: "Faible" }
export const severityStyles: Record<Severity, string> = {
  HIGH: "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300",
  MEDIUM: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300",
  LOW: "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300",
}
export const sideEffectSeverityLabels = { MILD: "Léger", MODERATE: "Modéré", SEVERE: "Sévère" } as const
export const percent = (rate: number | null) => rate === null ? "—" : `${Math.round(rate * 100)} %`

const invalidateMonitoring = (client: ReturnType<typeof useQueryClient>) => Promise.all([
  client.invalidateQueries({ queryKey: ["doctor-dashboard"] }),
  client.invalidateQueries({ queryKey: ["alerts"] }),
  client.invalidateQueries({ queryKey: ["patient-alerts"] }),
  client.invalidateQueries({ queryKey: ["side-effects"] }),
  client.invalidateQueries({ queryKey: ["other-intakes"] }),
  client.invalidateQueries({ queryKey: ["hiv-labs"] }),
])

export function useDoctorDashboard() {
  return useQuery({
    queryKey: ["doctor-dashboard"],
    queryFn: () => api.get<{ success: boolean } & Dashboard>("/doctor/dashboard"),
    refetchInterval: 60_000,
  })
}

export function usePatientAdherence(patientId: string, days: number, enabled = true) {
  return useQuery({
    queryKey: ["adherence", patientId, days],
    queryFn: () => api.get<{ success: boolean } & Adherence>(`/patients/${patientId}/adherence?days=${days}`),
    enabled: enabled && !!patientId,
  })
}

export function usePatientSideEffects(patientId: string, enabled = true) {
  return useQuery({
    queryKey: ["side-effects", patientId],
    queryFn: () => api.get<{ success: boolean; reports: SideEffectReport[] }>(`/patients/${patientId}/side-effects`),
    enabled: enabled && !!patientId,
  })
}

export function usePatientAlerts(patientId: string, enabled = true) {
  return useQuery({
    queryKey: ["patient-alerts", patientId],
    queryFn: () => api.get<{ success: boolean; alerts: Alert[] }>(`/patients/${patientId}/alerts`),
    enabled: enabled && !!patientId,
  })
}

export function useUpdateAlert() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, action, note }: { id: string; action: "ACKNOWLEDGE" | "RESOLVE"; note?: string }) =>
      api.patch<{ success: boolean; message: string }>(`/alerts/${id}`, { action, ...(note ? { note } : {}) }),
    onSuccess: () => invalidateMonitoring(client),
  })
}

export function useReviewSideEffect(patientId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ reportId, note }: { reportId: string; note?: string }) =>
      api.post<{ success: boolean; message: string }>(`/patients/${patientId}/side-effects/${reportId}/review`, note ? { note } : {}),
    onSuccess: () => invalidateMonitoring(client),
  })
}
