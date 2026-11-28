import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"

export type HivLabType = "VIRAL_LOAD" | "CD4"
export type ViralLoadStatus = "UNDETECTABLE" | "LOW_LEVEL" | "UNSUPPRESSED"
export type Cd4Status = "ADVANCED" | "LOW" | "NORMAL"

export interface HivLabResult {
  id: string
  type: HivLabType
  value: number | null
  belowDetection: boolean
  detectionLimit: number | null
  sampledOn: string
  laboratory: string | null
  notes: string | null
  enteredBy: string
  createdAt: string
  /** Retiré (saisi par erreur) : visible barré par l'équipe, exclu des calculs. */
  retractedAt: string | null
  retractionReason: string | null
  retractedBy: string | null
}

type LabRow = { type: HivLabType; value: number | null; belowDetection: boolean; sampledOn: string }

export interface HivLabs {
  results: HivLabResult[]
  arvStartedOn: string | null
  summary: {
    viralLoad: { latest: LabRow | null; status: ViralLoadStatus | null; failureSuspected: boolean; nextDueOn: string | null; overdue: boolean }
    cd4: { latest: LabRow | null; status: Cd4Status | null }
  }
}

export interface VirologyStatistics {
  onArv: number
  withRecentViralLoad: number
  suppressed: number
  undetectable: number
  overdue: number
  failureSuspected: number
  advancedDisease: number
}

export const viralLoadLabels: Record<ViralLoadStatus, string> = { UNDETECTABLE: "Indétectable", LOW_LEVEL: "Virémie faible", UNSUPPRESSED: "Non supprimée" }
export const viralLoadStyles: Record<ViralLoadStatus, string> = {
  UNDETECTABLE: "border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-200",
  LOW_LEVEL: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200",
  UNSUPPRESSED: "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200",
}
export const cd4Labels: Record<Cd4Status, string> = { ADVANCED: "Maladie avancée (< 200)", LOW: "Bas (200-499)", NORMAL: "≥ 500" }

const number = new Intl.NumberFormat("fr-FR")
/** « < 40 copies/mL », « Indétectable », « 12 000 copies/mL », « 350 /µL ». */
export const formatLab = (row: { type: HivLabType; value: number | null; belowDetection: boolean; detectionLimit?: number | null }) =>
  row.belowDetection ? (row.detectionLimit ? `< ${number.format(row.detectionLimit)} copies/mL` : "Indétectable")
    : `${number.format(row.value ?? 0)} ${row.type === "VIRAL_LOAD" ? "copies/mL" : "/µL"}`

export function useHivLabs(patientId: string) {
  return useQuery({ queryKey: ["hiv-labs", patientId], queryFn: () => api.get<HivLabs>(`/patients/${patientId}/hiv-labs`), enabled: !!patientId })
}

export type HivLabInput = { type: HivLabType; value?: number | null; belowDetection: boolean; detectionLimit?: number | null; sampledOn: string; laboratory?: string; notes?: string }

const invalidateLabs = (client: ReturnType<typeof useQueryClient>, patientId: string) => Promise.all([
  client.invalidateQueries({ queryKey: ["hiv-labs", patientId] }),
  client.invalidateQueries({ queryKey: ["patient-alerts"] }),
  client.invalidateQueries({ queryKey: ["alerts"] }),
  client.invalidateQueries({ queryKey: ["doctor-dashboard"] }),
])

export function useRetractHivLab(patientId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ resultId, reason }: { resultId: string; reason: string }) => api.post<{ success: boolean; message: string }>(`/patients/${patientId}/hiv-labs/${resultId}/retract`, { reason }),
    onSuccess: () => invalidateLabs(client, patientId),
  })
}

export function useCreateHivLab(patientId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: HivLabInput) => api.post<{ success: boolean; message: string }>(`/patients/${patientId}/hiv-labs`, body),
    onSuccess: () => Promise.all([
      client.invalidateQueries({ queryKey: ["hiv-labs", patientId] }),
      client.invalidateQueries({ queryKey: ["patient-alerts"] }),
      client.invalidateQueries({ queryKey: ["alerts"] }),
      client.invalidateQueries({ queryKey: ["doctor-dashboard"] }),
    ]),
  })
}
