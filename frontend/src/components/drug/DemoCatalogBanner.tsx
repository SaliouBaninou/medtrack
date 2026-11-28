import { TriangleAlert } from "lucide-react"
import { useDrugKnowledgeStatus } from "@/hooks/use-drug-knowledge"

/**
 * Avertissement tant que le catalogue fictif de démonstration est présent : ses médicaments et interactions
 * n'existent pas et ne doivent jamais guider une décision clinique (purge : npm run purge:medication-demo).
 */
export function DemoCatalogBanner({ compact = false }: { compact?: boolean }) {
  const status = useDrugKnowledgeStatus()
  if (!status.data?.demoCatalog) return null
  return <div role="alert" className="flex items-start gap-2 rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
    <TriangleAlert className="mt-0.5 size-4 shrink-0" />
    <p><span className="font-semibold">Catalogue de démonstration.</span>{compact ? " Médicaments et interactions fictifs : ne pas utiliser pour un vrai patient." : " Les médicaments « DEMO FICTIF » et les interactions « TEST UNIQUEMENT » sont fictifs : ils servent à tester l’interface et ne doivent jamais guider une décision clinique. Ils seront retirés avant la mise en production."}</p>
  </div>
}
