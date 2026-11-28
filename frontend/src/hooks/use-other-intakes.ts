import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"

export type IntakeCategory = "PLANT" | "SELF_MEDICATION" | "SUPPLEMENT" | "ALCOHOL" | "OTHER"
export type IntakeFrequency = "DAILY" | "WEEKLY" | "OCCASIONAL"

export const intakeCategoryLabels: Record<IntakeCategory, string> = {
  PLANT: "Plante, tisane, remède traditionnel",
  SELF_MEDICATION: "Médicament sans ordonnance",
  SUPPLEMENT: "Complément, vitamines",
  ALCOHOL: "Alcool",
  OTHER: "Autre",
}
export const intakeCategoryShort: Record<IntakeCategory, string> = { PLANT: "Plante", SELF_MEDICATION: "Automédication", SUPPLEMENT: "Complément", ALCOHOL: "Alcool", OTHER: "Autre" }
export const intakeFrequencyLabels: Record<IntakeFrequency, string> = { DAILY: "Tous les jours", WEEKLY: "Chaque semaine", OCCASIONAL: "De temps en temps" }

export interface OtherIntake {
  id: string
  category: IntakeCategory
  name: string
  frequency: IntakeFrequency
  details: string | null
  startedOn: string | null
  stoppedOn: string | null
  createdAt: string
  recognizedAs: string | null
  declaredBy: string
  declaredByPatient: boolean
  attention: boolean
}

export interface IntakeFinding {
  key: string
  kind: "INTERACTION" | "DUPLICATE" | "ALLERGY" | "CONTRAINDICATION"
  severity: string
  medications: string[]
  substances: string[]
  description: string
  recommendation: string | null
  reviewStatus: string
  source: { name: string; publisher: string | null; reference: string | null } | null
  requiresJustification: boolean
}

export interface OtherIntakesResponse {
  intakes: OtherIntake[]
  analysis: { findings: IntakeFinding[]; unrecognized: string[]; disclaimer: string }
}

export interface IntakeSuggestion { label: string; detail: string | null; ingredientId: string | null; medicationId: string | null }

export const findingSeverityLabels: Record<string, string> = {
  CONTRAINDICATED: "Contre-indiqué",
  NOT_RECOMMENDED: "Déconseillé",
  PRECAUTION: "Précaution",
  CONSIDER: "À prendre en compte",
  INSUFFICIENT_DATA: "Données insuffisantes",
  DUPLICATE: "Même substance",
  ALLERGY: "Allergie",
}

export function useOtherIntakes(patientId: string) {
  return useQuery({
    queryKey: ["other-intakes", patientId],
    queryFn: () => api.get<OtherIntakesResponse>(`/patients/${patientId}/other-intakes`),
    enabled: !!patientId,
  })
}

export function useIntakeSuggestions(category: IntakeCategory, q: string) {
  return useQuery({
    queryKey: ["intake-suggestions", category, q],
    queryFn: () => api.get<{ suggestions: IntakeSuggestion[] }>(`/other-intakes/suggestions?category=${category}&q=${encodeURIComponent(q)}`),
    staleTime: 60_000,
  })
}

const invalidate = (client: ReturnType<typeof useQueryClient>, patientId: string) => Promise.all([
  client.invalidateQueries({ queryKey: ["other-intakes", patientId] }),
  client.invalidateQueries({ queryKey: ["patient-alerts"] }),
  client.invalidateQueries({ queryKey: ["alerts"] }),
  client.invalidateQueries({ queryKey: ["doctor-dashboard"] }),
])

export type IntakeInput = { category: IntakeCategory; name: string; ingredientId?: string | null; medicationId?: string | null; frequency: IntakeFrequency; details?: string; startedOn?: string }

export function useCreateIntake(patientId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: IntakeInput) => api.post<{ success: boolean; message: string; attention: boolean; recognized: boolean }>(`/patients/${patientId}/other-intakes`, body),
    onSuccess: () => invalidate(client, patientId),
  })
}

export function useStopIntake(patientId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (intakeId: string) => api.patch<{ success: boolean; message: string }>(`/patients/${patientId}/other-intakes/${intakeId}`, { stopped: true }),
    onSuccess: () => invalidate(client, patientId),
  })
}
