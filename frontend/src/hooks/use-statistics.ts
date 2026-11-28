import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import type { Province } from "@/lib/provinces"

type Share = number | null
export type IntakeCategory = "PLANT" | "SELF_MEDICATION" | "SUPPLEMENT" | "ALCOHOL" | "OTHER"

/** Indicateurs agrégés d'un périmètre ; un pourcentage nul signifie « effectif trop faible pour être publié » (moins de 5 patients). */
export interface Indicators {
  patients: number
  adherence: { measuredPatients: number; done: number; evaluated: number; rate: Share; goodAdherence: number; goodAdherenceShare: Share }
  lines: { onArv: number; byLine: Record<"1" | "2" | "3", number>; changed: number; byLineShare: Record<"1" | "2" | "3", Share>; changedShare: Share }
  virology: { onArv: number; withRecentViralLoad: number; suppressed: number; undetectable: number; overdue: number; failureSuspected: number; advancedDisease: number; testedShare: Share; suppressedShare: Share }
  otherIntakes: { declaring: number; declaringShare: Share; byCategory: Record<IntakeCategory, number> }
  sideEffects30: number
  activeAlerts: number
}

export interface Statistics {
  scope: { level: "NATIONAL" | "PROVINCE" | "ETABLISSEMENT"; etablissementId?: string; province?: Province }
  indicators: Indicators
  monthly: { month: string; done: number; evaluated: number; patients: number; rate: Share }[]
  byProvince: { key: Province | "NON_RENSEIGNEE"; indicators: Indicators }[]
  byEtablissement: { key: string; name: string; province: Province | null; city: string | null; indicators: Indicators }[]
  etablissementsWithoutProvince: string[]
  /** Rétention en soins : répartition par statut de suivi, non publiée sous 5 patients. */
  retention?: { total: number; published: false } | { total: number; published: true; inCare: number; retainedShare: number; counts: Record<"ACTIVE" | "TRANSFERRED_OUT" | "LOST_TO_FOLLOW_UP" | "STOPPED" | "DECEASED", number> }
}

export const MIN_DENOMINATOR = 5

export function useStatistics(filters: { province?: string; etablissementId?: string } = {}) {
  const params = new URLSearchParams()
  if (filters.province) params.set("province", filters.province)
  if (filters.etablissementId) params.set("etablissementId", filters.etablissementId)
  const query = params.toString()
  return useQuery({ queryKey: ["statistics", query], queryFn: () => api.get<Statistics>(`/statistics${query ? `?${query}` : ""}`) })
}

/** « 87 % », ou « — » si l'effectif est trop faible. */
export const pct = (value: Share) => value === null ? "—" : `${Math.round(value * 100)} %`
