import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { labelOf } from "@/hooks/use-hiv-diagnosis"

/** Affections et stade clinique OMS qu'elles évoquent (classification OMS 2007) ; reflète le catalogue du serveur. */
export const OI_CONDITIONS: [string, string, number | null][] = [
  ["TUBERCULOSIS_PULMONARY", "Tuberculose pulmonaire", 3],
  ["TUBERCULOSIS_EXTRAPULMONARY", "Tuberculose extrapulmonaire", 4],
  ["PNEUMOCYSTIS_PNEUMONIA", "Pneumocystose (PCP)", 4],
  ["SEVERE_BACTERIAL_PNEUMONIA", "Infection bactérienne sévère (pneumonie…)", 3],
  ["CRYPTOCOCCOSIS", "Cryptococcose (dont méningite)", 4],
  ["CEREBRAL_TOXOPLASMOSIS", "Toxoplasmose cérébrale", 4],
  ["ORAL_CANDIDIASIS", "Candidose buccale persistante", 3],
  ["OESOPHAGEAL_CANDIDIASIS", "Candidose œsophagienne", 4],
  ["ORAL_HAIRY_LEUKOPLAKIA", "Leucoplasie chevelue buccale", 3],
  ["HERPES_ZOSTER", "Zona", 2],
  ["CHRONIC_HERPES_SIMPLEX", "Herpès chronique (> 1 mois)", 4],
  ["KAPOSI_SARCOMA", "Sarcome de Kaposi", 4],
  ["CMV_DISEASE", "Infection à CMV (rétinite ou organe)", 4],
  ["CHRONIC_CRYPTOSPORIDIOSIS", "Cryptosporidiose chronique", 4],
  ["DISSEMINATED_NTM", "Mycobactériose atypique disséminée", 4],
  ["PML", "Leucoencéphalopathie multifocale progressive", 4],
  ["HIV_WASTING_SYNDROME", "Syndrome cachectique lié au VIH", 4],
  ["OTHER", "Autre affection", null],
]
export const OI_CONDITION_OPTIONS: [string, string][] = OI_CONDITIONS.map(([id, name]) => [id, name])
export const OI_CERTAINTIES: [string, string][] = [["SUSPECTED", "Suspectée"], ["CONFIRMED", "Confirmée"]]
export const OI_STATUSES: [string, string][] = [["ACTIVE", "En cours"], ["RESOLVED", "Résolue"], ["RULED_OUT", "Écartée"]]
/** Nom affiché : le nom saisi pour une affection « autre », sinon le libellé du catalogue (ou le code brut s'il est inconnu). */
export const infectionName = (item: { condition: string; otherName: string | null }) => item.condition === "OTHER" && item.otherName ? item.otherName : labelOf(OI_CONDITION_OPTIONS, item.condition)

export interface Infection {
  id: string; condition: string; otherName: string | null; certainty: "SUSPECTED" | "CONFIRMED"; status: "ACTIVE" | "RESOLVED" | "RULED_OUT"
  site: string | null; diagnosisMethod: string | null; onsetOn: string | null; diagnosedOn: string; endedOn: string | null
  treatment: string | null; treatmentStartedOn: string | null; treatmentEndedOn: string | null; notes: string | null
  enteredBy: string; retractedAt: string | null; retractedBy: string | null; retractionReason: string | null
}
export type InfectionWarning = { code: string; infectionId: string | null; message: string }
export type InfectionInput = Omit<Infection, "id" | "enteredBy" | "retractedAt" | "retractedBy" | "retractionReason"> & { reason?: string }

const key = (patientId: string) => ["opportunistic-infections", patientId]

export function useInfections(patientId: string) {
  return useQuery({ queryKey: key(patientId), queryFn: () => api.get<{ infections: Infection[]; warnings: InfectionWarning[] }>(`/patients/${patientId}/opportunistic-infections`) })
}

function useWrite<T>(patientId: string, request: (body: T) => Promise<{ message: string }>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: request,
    onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: key(patientId) }), client.invalidateQueries({ queryKey: ["medical-record", patientId] }), client.invalidateQueries({ queryKey: ["medical-timeline", patientId] }), client.invalidateQueries({ queryKey: ["record-revisions", patientId] })]),
  })
}

export const useCreateInfection = (patientId: string) => useWrite(patientId, (body: InfectionInput) => api.post<{ message: string }>(`/patients/${patientId}/opportunistic-infections`, body))
export const useUpdateInfection = (patientId: string) => useWrite(patientId, ({ id, ...body }: InfectionInput & { id: string }) => api.patch<{ message: string }>(`/patients/${patientId}/opportunistic-infections/${id}`, body))
export const useRetractInfection = (patientId: string) => useWrite(patientId, ({ id, reason }: { id: string; reason: string }) => api.post<{ message: string }>(`/patients/${patientId}/opportunistic-infections/${id}/retract`, { reason }))
