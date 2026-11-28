import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"

export type AppointmentStatus = "SCHEDULED" | "COMPLETED" | "MISSED" | "CANCELLED"
export type AppointmentType = "CONSULTATION" | "FOLLOW_UP" | "LAB_TEST" | "TREATMENT_RENEWAL" | "PSYCHOLOGICAL" | "OTHER"

export const APPOINTMENT_TYPES: [AppointmentType, string][] = [
  ["CONSULTATION", "Consultation"], ["FOLLOW_UP", "Contrôle de suivi"], ["LAB_TEST", "Bilan biologique"],
  ["TREATMENT_RENEWAL", "Renouvellement du traitement"], ["PSYCHOLOGICAL", "Séance psychologique"], ["OTHER", "Autre"],
]
export const APPOINTMENT_STATUS: Record<AppointmentStatus, string> = { SCHEDULED: "Planifié", COMPLETED: "Honoré", MISSED: "Manqué", CANCELLED: "Annulé" }
export const appointmentTypeLabel = (type: string) => APPOINTMENT_TYPES.find(([id]) => id === type)?.[1] ?? type

export interface Appointment {
  id: string
  patientId: string
  patientName?: string
  type: AppointmentType
  scheduledAt: string
  durationMinutes: number
  location: string | null
  reason: string | null
  status: AppointmentStatus
  statusNote: string | null
  statusChangedAt: string | null
  professionalUserId: string
  professionalName: string
  /** Passé et non clôturé : le professionnel doit indiquer s'il a été honoré ou manqué. */
  needsClosing: boolean
  /** L'utilisateur connecté peut modifier ce rendez-vous (médecin traitant, ou psychologue pour ses séances). */
  canManage: boolean
}

export type AgendaCounts = { toClose: number; upcoming7: number; missed30: number }

const invalidate = (client: ReturnType<typeof useQueryClient>, patientId?: string) => Promise.all([
  client.invalidateQueries({ queryKey: ["appointments"] }),
  client.invalidateQueries({ queryKey: ["agenda"] }),
  ...(patientId ? [client.invalidateQueries({ queryKey: ["adherence", patientId] }), client.invalidateQueries({ queryKey: ["patient-alerts", patientId] })] : []),
  client.invalidateQueries({ queryKey: ["doctor-dashboard"] }),
])

export function usePatientAppointments(patientId: string) {
  return useQuery({ queryKey: ["appointments", patientId], queryFn: () => api.get<{ appointments: Appointment[] }>(`/patients/${patientId}/appointments`) })
}

export function useAgenda(params: { from?: string; to?: string; status?: string }) {
  const search = new URLSearchParams(Object.entries(params).filter(([, value]) => value) as [string, string][])
  return useQuery({ queryKey: ["agenda", params], queryFn: () => api.get<{ counts: AgendaCounts; appointments: Appointment[] }>(`/appointments?${search}`) })
}

export type AppointmentInput = { type: AppointmentType; scheduledAt: string; durationMinutes: number; location?: string; reason?: string }

export function useCreateAppointment(patientId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (data: AppointmentInput) => api.post<{ message: string }>(`/patients/${patientId}/appointments`, data),
    onSuccess: () => invalidate(client, patientId),
  })
}

export function useUpdateAppointment() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ patientId, id, ...data }: Partial<Omit<AppointmentInput, "location" | "reason">> & { location?: string | null; reason?: string | null; patientId: string; id: string }) => api.patch<{ message: string }>(`/patients/${patientId}/appointments/${id}`, data),
    onSuccess: (_data, variables) => invalidate(client, variables.patientId),
  })
}

export function useSetAppointmentStatus() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ patientId, id, status, note }: { patientId: string; id: string; status: "COMPLETED" | "MISSED" | "CANCELLED"; note?: string }) =>
      api.post<{ message: string }>(`/patients/${patientId}/appointments/${id}/status`, note ? { status, note } : { status }),
    onSuccess: (_data, variables) => invalidate(client, variables.patientId),
  })
}
