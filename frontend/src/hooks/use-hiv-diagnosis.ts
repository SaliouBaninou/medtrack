import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"

export type HivDiagnosisStatus = "PRESUMPTIVE" | "CONFIRMED"
export const HIV_TYPES: [string, string][] = [["HIV_1", "VIH-1"], ["HIV_2", "VIH-2"], ["HIV_1_AND_2", "VIH-1 et VIH-2"], ["UNDETERMINED", "Non déterminé"]]
export const TRANSMISSION_MODES: [string, string][] = [["SEXUAL", "Sexuelle"], ["MOTHER_TO_CHILD", "Mère-enfant"], ["BLOOD", "Sanguine (transfusion, soins)"], ["INJECTION_DRUG_USE", "Usage de drogues injectables"], ["OCCUPATIONAL", "Exposition professionnelle"], ["UNKNOWN", "Inconnu"], ["OTHER", "Autre"]]
export const HIV_TEST_TYPES: [string, string][] = [["RAPID_TEST", "Test rapide"], ["ELISA", "ELISA"], ["WESTERN_BLOT", "Western blot"], ["IMMUNOBLOT", "Immunoblot"], ["PCR_DNA", "PCR ADN"], ["PCR_RNA", "PCR ARN"], ["OTHER", "Autre"]]
export const HIV_TEST_RESULTS: [string, string][] = [["POSITIVE", "Positif"], ["NEGATIVE", "Négatif"], ["INDETERMINATE", "Indéterminé"]]
export const labelOf = (options: [string, string][], value: string | null | undefined) => options.find(([id]) => id === value)?.[1] ?? value ?? "—"

export interface HivDiagnosis {
  id: string; status: HivDiagnosisStatus; hivType: string; diagnosedOn: string; confirmedOn: string | null; careEntryOn: string | null
  transmissionMode: string | null; notes: string | null; createdBy: string; updatedAt: string
}
type Retractable = { retractedAt: string | null; retractedBy: string | null; retractionReason: string | null; enteredBy: string }
export type HivTest = Retractable & { id: string; testType: string; testName: string | null; result: string; performedOn: string; laboratory: string | null; notes: string | null }
export type HivStage = Retractable & { id: string; stage: number; assessedOn: string; notes: string | null }

export interface HivDiagnosisResponse {
  diagnosis: HivDiagnosis | null
  tests: HivTest[]
  stages: HivStage[]
  stage: { current: { stage: number; assessedOn: string } | null; highest: number | null }
  warnings: { code: string; message: string }[]
}

const key = (patientId: string) => ["hiv-diagnosis", patientId]

export function useHivDiagnosis(patientId: string) {
  return useQuery({ queryKey: key(patientId), queryFn: () => api.get<HivDiagnosisResponse>(`/patients/${patientId}/hiv-diagnosis`) })
}

function useWrite<T>(patientId: string, request: (body: T) => Promise<{ message: string }>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: request,
    onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: key(patientId) }), client.invalidateQueries({ queryKey: ["medical-record", patientId] }), client.invalidateQueries({ queryKey: ["medical-timeline", patientId] }), client.invalidateQueries({ queryKey: ["record-revisions", patientId] })]),
  })
}

export type DiagnosisInput = { status: HivDiagnosisStatus; hivType: string; diagnosedOn: string; confirmedOn: string | null; careEntryOn: string | null; transmissionMode: string | null; notes: string | null; reason?: string }
export const useSaveHivDiagnosis = (patientId: string) => useWrite(patientId, (body: DiagnosisInput) => api.put<{ message: string }>(`/patients/${patientId}/hiv-diagnosis`, body))
export const useAddHivTest = (patientId: string) => useWrite(patientId, (body: { testType: string; testName?: string; result: string; performedOn: string; laboratory?: string; notes?: string }) => api.post<{ message: string }>(`/patients/${patientId}/hiv-diagnosis/tests`, body))
export const useAddHivStage = (patientId: string) => useWrite(patientId, (body: { stage: number; assessedOn: string; notes?: string }) => api.post<{ message: string }>(`/patients/${patientId}/hiv-diagnosis/stages`, body))
export const useRetractHivItem = (patientId: string) => useWrite(patientId, ({ kind, id, reason }: { kind: "tests" | "stages"; id: string; reason: string }) => api.post<{ message: string }>(`/patients/${patientId}/hiv-diagnosis/${kind}/${id}/retract`, { reason }))
