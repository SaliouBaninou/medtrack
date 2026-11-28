import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"

export type Schedule =
  | { type: "DAILY"; times: string[] }
  | { type: "WEEKLY"; days: number[]; times: string[] }
  | { type: "INTERVAL"; everyDays: number; times: string[] }

export type PrescriptionStatus = "DRAFT" | "ACTIVE" | "PAUSED" | "COMPLETED" | "CANCELLED"

export interface PrescriptionItem {
  id: string
  lineageId: string
  version: number
  medicationId: string
  doseQuantity: string
  doseUnit: string
  schedule: Schedule
  instructions: string | null
  validFrom: string
  medication: { id: string; brandName: string; inn: string | null; dosage: string | null; form: string | null; route: string | null; isArv?: boolean }
}

export interface SafetySource { name: string; publisher: string | null; reference: string | null }

export interface SafetyFinding {
  key: string
  kind: "INTERACTION" | "DUPLICATE" | "ALLERGY" | "CONTRAINDICATION" | "PRECAUTION"
  severity: string
  withCurrentTreatment: boolean
  medications: string[]
  substances: string[]
  description: string
  recommendation: string | null
  reviewStatus: string
  source: SafetySource | null
  requiresJustification: boolean
}

export interface SafetyReport {
  findings: SafetyFinding[]
  requiresJustification: boolean
  unknownMedicationIds: string[]
  medicationsWithoutIngredients: string[]
  analysisComplete: boolean
  disclaimer: string
}

export interface SafetyOverride { id: string; justification: string; findings: SafetyFinding[]; createdAt: string }

export interface Prescription {
  id: string
  patientId: string
  status: PrescriptionStatus
  startDate: string
  endDate: string | null
  instructions: string | null
  statusReason: string | null
  createdAt: string
  updatedAt: string
  doctorName: string
  diagnosis: { id: string; name: string } | null
  /** Ligne thérapeutique ARV (1, 2 ou 3), null pour une ordonnance sans ARV. */
  treatmentLine: number | null
  /** Attribués à la validation (P2.8) ; null pour un brouillon. */
  number: string | null
  validatedAt: string | null
  validatedByName: string | null
  /** Ordonnance d'origine d'un renouvellement. */
  renewedFromId: string | null
  items: PrescriptionItem[]
  safetyOverrides?: SafetyOverride[]
}

export interface DoctorPrescription {
  id: string
  patientId: string
  patientName: string
  status: PrescriptionStatus
  startDate: string
  endDate: string | null
  createdAt: string
  medications: string[]
}

export interface PrescriptionPayload {
  diagnosisId?: string | null
  startDate: string
  endDate?: string | null
  instructions?: string
  items: { lineageId?: string; medicationId: string; doseQuantity: string; doseUnit: string; schedule: Schedule; instructions?: string }[]
  safetyOverride?: { justification: string; acknowledgedKeys: string[] }
  treatmentLine?: number | null
  lineChange?: { reason: LineChangeReason; note?: string }
  /** Création en brouillon : aucune prise, invisible du patient. */
  asDraft?: boolean
}

export type LineChangeReason = "TREATMENT_FAILURE" | "ADVERSE_EFFECTS" | "INTERACTIONS" | "STOCK_OUT" | "SIMPLIFICATION" | "OTHER"

/** Causes d'un changement de ligne ARV (statistiques d'établissement). */
export const lineChangeReasonLabels: Record<LineChangeReason | "INITIAL", string> = {
  INITIAL: "Mise en place",
  TREATMENT_FAILURE: "Échec thérapeutique",
  ADVERSE_EFFECTS: "Effets indésirables",
  INTERACTIONS: "Interactions médicamenteuses",
  STOCK_OUT: "Rupture de stock",
  SIMPLIFICATION: "Simplification du traitement",
  OTHER: "Autre",
}

export const lineLabel = (line: number) => `Ligne ${line}`

/** Couleur d'une ligne : la ligne 1 est la situation attendue ; les lignes 2 et 3 signalent un schéma de recours. */
export const lineBadgeClass = (line: number) => line === 1
  ? "border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-900 dark:bg-teal-950/40 dark:text-teal-200"
  : line === 2
    ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
    : "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"

export interface TreatmentLines {
  current: {
    line: number
    since: string
    regimen: { prescriptionId: string; line: number | null; status: PrescriptionStatus; startDate: string; medications: { name: string; inn: string | null }[] } | null
  } | null
  history: { id: string; fromLine: number | null; toLine: number; reason: LineChangeReason | "INITIAL"; note: string | null; createdAt: string; prescriptionId: string; decidedBy: string }[]
}

export function usePatientTreatmentLines(patientId: string) {
  return useQuery({
    queryKey: ["treatment-lines", patientId],
    queryFn: () => api.get<{ success: boolean } & TreatmentLines>(`/patients/${patientId}/treatment-lines`),
    enabled: !!patientId,
  })
}

export interface MedicationOption { id: string; brandName: string; inn: string | null; dosage: string | null; form: string | null; classCodes?: string[] }

const key = (patientId: string) => ["prescriptions", patientId]

export function usePatientPrescriptions(patientId: string) {
  return useQuery({
    queryKey: key(patientId),
    queryFn: () => api.get<{ success: boolean; prescriptions: Prescription[] }>(`/patients/${patientId}/prescriptions`),
    enabled: !!patientId,
  })
}

export function useDoctorPrescriptions(status: PrescriptionStatus | "ALL") {
  return useQuery({
    queryKey: ["doctor-prescriptions", status],
    queryFn: () => api.get<{ success: boolean; prescriptions: DoctorPrescription[] }>(`/prescriptions?${new URLSearchParams({ status })}`),
  })
}

export function useMedicationSearch(search: string) {
  return useQuery({
    queryKey: ["medication-search", search],
    queryFn: () => api.get<{ items: MedicationOption[] }>(`/medications?${new URLSearchParams({ search, status: "ACTIVE", limit: "8" })}`),
    enabled: search.trim().length >= 2,
  })
}

export function checkPrescriptionSafety(patientId: string, medicationIds: string[], excludePrescriptionId?: string) {
  return api.post<{ success: boolean; safety: SafetyReport }>(`/patients/${patientId}/prescriptions/safety-check`, {
    medicationIds,
    ...(excludePrescriptionId ? { excludePrescriptionId } : {}),
  })
}

export function useSavePrescription(patientId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ prescriptionId, payload }: { prescriptionId?: string; payload: PrescriptionPayload }) => prescriptionId
      ? api.put<{ success: boolean; message: string }>(`/patients/${patientId}/prescriptions/${prescriptionId}`, payload)
      : api.post<{ success: boolean; message: string }>(`/patients/${patientId}/prescriptions`, payload),
    onSuccess: () => Promise.all([
      client.invalidateQueries({ queryKey: key(patientId) }), client.invalidateQueries({ queryKey: ["doctor-prescriptions"] }),
      client.invalidateQueries({ queryKey: ["treatment-lines", patientId] }), client.invalidateQueries({ queryKey: ["doctor-dashboard"] }),
    ]),
  })
}

const invalidateAll = (client: ReturnType<typeof useQueryClient>, patientId: string) => Promise.all([
  client.invalidateQueries({ queryKey: key(patientId) }), client.invalidateQueries({ queryKey: ["doctor-prescriptions"] }),
  client.invalidateQueries({ queryKey: ["treatment-lines", patientId] }), client.invalidateQueries({ queryKey: ["doctor-dashboard"] }),
])

export type ValidatePayload = { safetyOverride?: PrescriptionPayload["safetyOverride"]; lineChange?: PrescriptionPayload["lineChange"] }

/** Validation d'un brouillon (P2.8) : numéro, signature et prises planifiées ; le serveur refait le contrôle de sécurité. */
export function useValidatePrescription(patientId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ prescriptionId, payload }: { prescriptionId: string; payload: ValidatePayload }) =>
      api.post<{ success: boolean; message: string; number: string | null }>(`/patients/${patientId}/prescriptions/${prescriptionId}/validate`, payload),
    onSuccess: () => invalidateAll(client, patientId),
  })
}

/** Renouvellement : crée un brouillon prérempli à relire puis valider. */
export function useRenewPrescription(patientId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (prescriptionId: string) => api.post<{ success: boolean; message: string; prescriptionId: string; skipped: string[] }>(`/patients/${patientId}/prescriptions/${prescriptionId}/renew`, {}),
    onSuccess: () => invalidateAll(client, patientId),
  })
}

export interface PrintablePrescription {
  prescription: { number: string; status: PrescriptionStatus; validatedAt: string; startDate: string; endDate: string | null; instructions: string | null; treatmentLine: number | null }
  etablissement: { name: string; address: string; city: string | null; phone: string; email: string } | null
  prescriber: { name: string; specialty: string | null; department: string | null; professionalId: string | null } | null
  patient: { name: string; dateOfBirth: string; gender: string; code: string; fileNumber: string | null } | null
  diagnosis: { name: string; code: string | null } | null
  items: { brandName: string; inn: string | null; dosage: string | null; form: string | null; route: string | null; doseQuantity: string; quantityInWords: string | null; doseUnit: string; schedule: Schedule; instructions: string | null }[]
}

export function usePrintablePrescription(patientId: string, prescriptionId: string) {
  // Pas de cache : chaque ouverture est une impression tracée et doit refléter l'ordonnance en vigueur.
  return useQuery({ queryKey: ["prescription-print", patientId, prescriptionId], queryFn: () => api.get<PrintablePrescription>(`/patients/${patientId}/prescriptions/${prescriptionId}/print`), gcTime: 0, staleTime: 0, retry: false })
}

export function useSetPrescriptionStatus(patientId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ prescriptionId, status, reason }: { prescriptionId: string; status: "ACTIVE" | "PAUSED" | "CANCELLED"; reason?: string }) =>
      api.patch<{ success: boolean; message: string }>(`/patients/${patientId}/prescriptions/${prescriptionId}/status`, { status, ...(reason ? { reason } : {}) }),
    onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: key(patientId) }), client.invalidateQueries({ queryKey: ["doctor-prescriptions"] })]),
  })
}

/* ---------- Libellés ---------- */

export const statusLabels: Record<PrescriptionStatus, string> = { DRAFT: "Brouillon", ACTIVE: "En cours", PAUSED: "En pause", COMPLETED: "Terminé", CANCELLED: "Arrêté" }
const dayNames = ["lun", "mar", "mer", "jeu", "ven", "sam", "dim"]

export function scheduleLabel(schedule: Schedule) {
  const hours = schedule.times.join(", ")
  if (schedule.type === "WEEKLY") return `${schedule.days.map((day) => dayNames[day - 1]).join(", ")} à ${hours}`
  if (schedule.type === "INTERVAL") return `Tous les ${schedule.everyDays} jours à ${hours}`
  return `Chaque jour à ${hours}`
}
