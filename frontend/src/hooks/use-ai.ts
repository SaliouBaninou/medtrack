import { useMutation, useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"

/** Assistant d'IA explicatif (P5) : lecture seule, équipe soignante. Les réponses ne sont ni enregistrées ni mises en cache. */

export type AiAvailability =
  | { available: true; disclaimer: string }
  | { available: false; disclaimer: string; code: "AI_NOT_CONFIGURED" | "AI_CONSENT_MISSING" | "PATIENT_OUT_OF_CARE"; message: string }

export type AiRecordSummary = { disclaimer: string; model: string; generatedAt: string; summary: { sections: { title: string; points: string[] }[]; missingData: string[] } }
export type AiSafetyExplanation = { disclaimer: string; model?: string; generatedAt?: string; explanations: { key: string; explanation: string; toCheck: string[] }[] }

export function useAiAvailability(patientId: string) {
  return useQuery({ queryKey: ["ai-availability", patientId], queryFn: () => api.get<AiAvailability>(`/patients/${patientId}/ai/availability`), staleTime: 60_000 })
}

export function useAiRecordSummary(patientId: string) {
  return useMutation({ mutationFn: () => api.post<AiRecordSummary>(`/patients/${patientId}/ai/summary`, {}) })
}

export function useAiSafetyExplanation(patientId: string) {
  return useMutation({
    mutationFn: (body: { medicationIds: string[]; excludePrescriptionId?: string }) => api.post<AiSafetyExplanation>(`/patients/${patientId}/ai/explain-safety`, body),
  })
}
