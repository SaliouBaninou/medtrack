import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"

export type DrugKnowledgeStatus = { demoCatalog: boolean; canEdit: boolean; isSuperadmin: boolean; userId: string }

/** État de la base documentaire : catalogue de démonstration présent, droits de l'utilisateur (saisie, relecture). */
export function useDrugKnowledgeStatus() {
  return useQuery({ queryKey: ["drug-knowledge-status"], queryFn: () => api.get<DrugKnowledgeStatus>("/drug-knowledge/status"), staleTime: 5 * 60_000 })
}
