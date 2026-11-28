import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"

export type CareStatus = "ACTIVE" | "TRANSFERRED_OUT" | "LOST_TO_FOLLOW_UP" | "STOPPED" | "DECEASED"
export const CARE_STATUSES: [CareStatus, string][] = [
  ["ACTIVE", "Suivi actif"], ["TRANSFERRED_OUT", "Transféré"], ["LOST_TO_FOLLOW_UP", "Perdu de vue"], ["STOPPED", "Arrêt du suivi"], ["DECEASED", "Décédé"],
]
export const careStatusLabel = (status: string | null | undefined) => CARE_STATUSES.find(([id]) => id === status)?.[1] ?? "—"
/** Transfert, arrêt, décès : prises et rendez-vous futurs arrêtés (réversible). */
export const leavesCare = (status: CareStatus) => status === "TRANSFERRED_OUT" || status === "STOPPED" || status === "DECEASED"
export type LtfuSuggestion = { missedAt: string; days: number }

export interface CareStatusEvent {
  id: string; previousStatus: CareStatus; status: CareStatus; effectiveOn: string; reason: string; details: string | null; correction: boolean; actorName: string; createdAt: string
}
export interface CareStatusResponse {
  code: string; fileNumber: string | null; careStatus: CareStatus; careStatusSince: string | null; history: CareStatusEvent[]; ltfuSuggestion: LtfuSuggestion | null
}

const key = (patientId: string) => ["care-status", patientId]

export function useCareStatus(patientId: string) {
  return useQuery({ queryKey: key(patientId), queryFn: () => api.get<CareStatusResponse>(`/patients/${patientId}/care-status`) })
}

function useWrite<T>(patientId: string, request: (body: T) => Promise<{ message: string }>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: request,
    onSuccess: () => Promise.all([
      client.invalidateQueries({ queryKey: key(patientId) }), client.invalidateQueries({ queryKey: ["medical-record", patientId] }),
      client.invalidateQueries({ queryKey: ["medical-timeline", patientId] }), client.invalidateQueries({ queryKey: ["patients"] }),
      client.invalidateQueries({ queryKey: ["appointments"] }), client.invalidateQueries({ queryKey: ["agenda"] }), client.invalidateQueries({ queryKey: ["adherence", patientId] }),
    ]),
  })
}

export type CareStatusInput = { status: CareStatus; effectiveOn: string; reason: string; details?: string | null; correction?: boolean }
export const useSetCareStatus = (patientId: string) => useWrite(patientId, (body: CareStatusInput) => api.post<{ message: string }>(`/patients/${patientId}/care-status`, body))
export const useSetFileNumber = (patientId: string) => useWrite(patientId, (body: { fileNumber: string | null; reason?: string }) => api.put<{ message: string }>(`/patients/${patientId}/file-number`, body))
