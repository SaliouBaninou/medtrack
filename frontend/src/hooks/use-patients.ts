import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"
import type { Patient, PatientInput, PatientsResponse } from "@/zod-schemas/patients"

export const patientsKey = ["patients"] as const

export function useCreatePatientInvitation() {
  return useMutation({
    mutationFn: () => api.post<{ success: boolean; code: string; expiresAt: string; message: string }>("/patients/invitations", {}),
  })
}

export function usePatients(page: number, limit: number, search: string, careStatus = "") {
  const params = new URLSearchParams({ page: String(page), limit: String(limit) })
  if (search) params.set("search", search)
  if (careStatus) params.set("careStatus", careStatus)
  return useQuery({
    queryKey: [...patientsKey, page, limit, search, careStatus],
    queryFn: () => api.get<PatientsResponse>(`/patients?${params.toString()}`),
  })
}

export function useUpdatePatient(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (data: PatientInput) => api.put<{ message?: string }>(`/patients/${id}`, data),
    onSuccess: () => client.invalidateQueries({ queryKey: patientsKey }),
  })
}

export function useDeletePatient() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete<{ message?: string }>(`/patients/${id}`),
    onSuccess: () => client.invalidateQueries({ queryKey: patientsKey }),
  })
}

export function useSetPatientBan() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (data: { id: string; banned: boolean }) =>
      api.post<{ success: boolean; message: string }>(`/patients/${data.id}/${data.banned ? "ban" : "unban"}`, {}),
    onSuccess: () => client.invalidateQueries({ queryKey: patientsKey }),
  })
}

export function patientName(patient: Patient) {
  return patient.user?.name || "Patient"
}

export type ConsentTexts = { version: string; texts: Record<"CARE" | "RESEARCH" | "AI_ASSIST", { title: string; required: boolean; body: string }> }

/** Textes de consentement en vigueur (lecture publique), affichés quand le médecin recueille le consentement. */
export function useConsentTexts(enabled = true) {
  return useQuery({ queryKey: ["consent-texts"], queryFn: () => api.get<ConsentTexts>("/consents/current"), enabled, staleTime: 60 * 60_000 })
}

export type RegisterPatientInput = PatientInput & { name: string; email?: string; consents: { version: string; care: true; research: boolean; aiAssist: boolean } }

export function useRegisterPatient() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (data: RegisterPatientInput) => api.post<{ message: string; patient: { id: string }; invitationSent: boolean }>("/patients/register", data),
    onSuccess: () => client.invalidateQueries({ queryKey: patientsKey }),
  })
}

/** Ajoute l'e-mail d'un patient qui n'en avait pas et/ou (r)envoie l'invitation à l'application. */
export function useSendPatientAccess() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, email }: { id: string; email?: string }) => api.post<{ message: string }>(`/patients/${id}/access`, email ? { email } : {}),
    onSuccess: () => client.invalidateQueries({ queryKey: patientsKey }),
  })
}
