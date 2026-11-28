import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"

export type PsychologistStatus = "active" | "inactive"

export interface Psychologist {
  id: string
  userId: string
  title: string
  department: string | null
  phone: string | null
  status: PsychologistStatus
  linkedPatients: number
  user: { id: string; name: string; email: string }
}

type ProfileInput = { title: string; department?: string; phone?: string; status: PsychologistStatus }

/* ---------- Administrateur d'établissement ---------- */

export function usePsychologists(page: number, limit: number, search: string) {
  return useQuery({
    queryKey: ["psychologists", page, limit, search],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) })
      if (search.trim()) params.set("search", search.trim())
      return api.get<{ psychologists: Psychologist[]; pagination: { totalItems: number; totalPages: number } }>(`/psychologists?${params}`)
    },
  })
}

export function useSavePsychologist() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...data }: ProfileInput & { id?: string; name?: string; email?: string }) =>
      id ? api.put<{ message: string }>(`/psychologists/${id}`, data) : api.post<{ message: string; invitationSent: boolean }>("/psychologists", data),
    onSuccess: () => client.invalidateQueries({ queryKey: ["psychologists"] }),
  })
}

export function useResendPsychologistInvitation() {
  return useMutation({ mutationFn: (id: string) => api.post<{ message: string }>(`/psychologists/${id}/invitation`, {}) })
}

export function useDeactivatePsychologist() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete<{ message: string }>(`/psychologists/${id}`),
    onSuccess: () => client.invalidateQueries({ queryKey: ["psychologists"] }),
  })
}

/* ---------- Médecin traitant : lien avec le patient ---------- */

export type LinkedPsychologist = { id: string; title: string; name: string; status: string } | null

export function usePatientPsychologist(patientId: string) {
  return useQuery({
    queryKey: ["patient-psychologist", patientId],
    queryFn: () => api.get<{ psychologist: LinkedPsychologist }>(`/patients/${patientId}/psychologist`),
  })
}

export function useAvailablePsychologists(enabled: boolean) {
  return useQuery({
    queryKey: ["psychologists-available"],
    queryFn: () => api.get<{ psychologists: { id: string; name: string; title: string; department: string | null }[] }>("/psychologists/available"),
    enabled,
  })
}

export function useSetPatientPsychologist(patientId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (psychologistId: string | null) => api.put<{ message: string }>(`/patients/${patientId}/psychologist`, { psychologistId }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["patient-psychologist", patientId] }),
  })
}

/* ---------- Suivi psychologique ---------- */

export type PsychNote = {
  id: string; sessionAt: string; type: string; content: string; plan: string | null; riskLevel: string | null
  nextSessionOn: string | null; authorRole: "DOCTOR" | "PSYCHOLOGIST"; authorName: string; createdAt: string
}

export function usePsychNotes(patientId: string) {
  return useQuery({ queryKey: ["psych-notes", patientId], queryFn: () => api.get<{ notes: PsychNote[] }>(`/patients/${patientId}/psych-notes`) })
}

export function useCreatePsychNote(patientId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (data: { sessionAt: string; type: string; content: string; plan?: string; riskLevel?: string; nextSessionOn?: string }) =>
      api.post(`/patients/${patientId}/psych-notes`, data),
    onSuccess: () => client.invalidateQueries({ queryKey: ["psych-notes", patientId] }),
  })
}
