import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"

export type InternStatus = "active" | "inactive" | "suspended"

export interface Intern {
  id: string
  userId: string
  trainingLevel: string
  department: string
  phone: string | null
  status: InternStatus
  etablissementId: string
  activePatients: number
  created_at: string
  user: { id: string; name: string; email: string }
}

export interface AvailableIntern { id: string; name: string; email: string; trainingLevel: string; department: string; myActivePatients: number }

export interface InternPatient { id: string; patientId: string; patientName: string; patientEmail: string; phone: string; startedAt: string }

export interface PatientAssignment {
  id: string
  internId: string
  internName: string
  internEmail: string
  trainingLevel: string
  startedAt: string
  endedAt: string | null
}

type InternProfileInput = { trainingLevel: string; department: string; phone?: string; status: InternStatus }

/* ---------- Administrateur d'établissement ---------- */

export function useInterns(page: number, limit: number, search: string) {
  return useQuery({
    queryKey: ["interns", page, limit, search],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) })
      if (search.trim()) params.set("search", search.trim())
      return api.get<{
        success: boolean
        interns: Intern[]
        etablissement: { id: string; name: string } | null
        pagination: { currentPage: number; perPage: number; totalItems: number; totalPages: number }
      }>(`/interns?${params}`)
    },
  })
}

export function useCreateIntern() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (data: InternProfileInput & { name: string; email: string }) =>
      api.post<{ success: boolean; message: string; accountCreated: boolean; invitationSent: boolean }>("/interns", data),
    onSuccess: () => client.invalidateQueries({ queryKey: ["interns"] }),
  })
}

export function useUpdateIntern() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...data }: InternProfileInput & { id: string }) => api.put(`/interns/${id}`, data),
    onSuccess: () => client.invalidateQueries({ queryKey: ["interns"] }),
  })
}

export function useResendInternInvitation() {
  return useMutation({
    mutationFn: (id: string) => api.post<{ success: boolean; message: string }>(`/interns/${id}/invitation`, {}),
  })
}

export function useDeactivateIntern() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/interns/${id}`),
    onSuccess: () => client.invalidateQueries({ queryKey: ["interns"] }),
  })
}

/* ---------- Médecin : affectation de ses patients ---------- */

/** Stagiaires à qui le médecin a déjà confié au moins un patient. */
export function useMyInterns() {
  return useQuery({
    queryKey: ["interns-mine"],
    queryFn: () => api.get<{ success: boolean; interns: AvailableIntern[] }>("/interns/mine"),
  })
}

/** Recherche d'un stagiaire actif de l'établissement par son adresse e-mail exacte. */
export function lookupInternByEmail(email: string) {
  return api.get<{ success: boolean; intern: AvailableIntern }>(`/interns/lookup?${new URLSearchParams({ email: email.trim().toLowerCase() })}`)
}

export function usePatientAssignments(patientId: string, enabled = true) {
  return useQuery({
    queryKey: ["patient-assignments", patientId],
    queryFn: () => api.get<{ success: boolean; assignments: PatientAssignment[] }>(`/patients/${patientId}/assignments`),
    enabled: enabled && !!patientId,
  })
}

export function useAssignPatient(patientId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (internId: string) => api.post(`/patients/${patientId}/assignments`, { internId }),
    onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: ["patient-assignments", patientId] }), client.invalidateQueries({ queryKey: ["interns-mine"] })]),
  })
}

export function useEndAssignment(patientId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (assignmentId: string) => api.delete(`/patients/${patientId}/assignments/${assignmentId}`),
    onSuccess: () => client.invalidateQueries({ queryKey: ["patient-assignments", patientId] }),
  })
}

/* ---------- Médecin : affectation groupée depuis la fiche d'un stagiaire ---------- */

export function useInternAssignments(internId: string | null) {
  return useQuery({
    queryKey: ["intern-assignments", internId],
    queryFn: () => api.get<{ success: boolean; assignments: InternPatient[] }>(`/interns/${internId}/assignments`),
    enabled: !!internId,
  })
}

function useInternAssignmentMutation(path: "" | "/end") {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ internId, patientIds }: { internId: string; patientIds: string[] }) =>
      api.post<{ success: boolean; message: string }>(`/interns/${internId}/assignments${path}`, { patientIds }),
    onSuccess: () => Promise.all([
      client.invalidateQueries({ queryKey: ["intern-assignments"] }),
      client.invalidateQueries({ queryKey: ["interns-mine"] }),
      client.invalidateQueries({ queryKey: ["patient-assignments"] }),
    ]),
  })
}

export const useAssignPatientsToIntern = () => useInternAssignmentMutation("")
export const useUnassignPatientsFromIntern = () => useInternAssignmentMutation("/end")

