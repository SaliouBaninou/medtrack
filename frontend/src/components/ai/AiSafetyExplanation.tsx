import { Loader2, Sparkles } from "lucide-react"
import { Button } from "@/components/ui/button"
import { errorText } from "@/lib/format"
import { useAiAvailability, useAiSafetyExplanation } from "@/hooks/use-ai"
import type { SafetyReport } from "@/hooks/use-prescriptions"
import { AiDisclaimer } from "./AiDisclaimer"

type Props = { patientId: string; report: SafetyReport; medicationIds: string[]; excludePrescriptionId?: string | undefined }

/**
 * Explication IA des constats du contrôle de sécurité (P5). Le serveur recalcule le contrôle et n'explique que ses constats.
 * Information seulement : ne coche aucune alerte, ne remplit pas la justification, ne modifie pas l'ordonnance.
 */
export function AiSafetyExplanation({ patientId, report, medicationIds, excludePrescriptionId }: Props) {
  const availability = useAiAvailability(patientId)
  const explain = useAiSafetyExplanation(patientId)
  const state = availability.data
  if (!report.findings.length || !state || (!state.available && state.code === "AI_NOT_CONFIGURED")) return null
  const titleOf = (key: string) => {
    const finding = report.findings.find((item) => item.key === key)
    return finding ? finding.medications.join(" + ") : key
  }

  return <div className="space-y-3 rounded-lg border border-violet-300/60 p-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="flex items-center gap-2 font-medium"><Sparkles className="size-4 text-violet-700" />Comprendre ces alertes</p>
      <Button type="button" size="sm" variant="outline" disabled={!state.available || explain.isPending}
        onClick={() => explain.mutate({ medicationIds, ...(excludePrescriptionId ? { excludePrescriptionId } : {}) })}>
        {explain.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}Expliquer avec l’IA
      </Button>
    </div>
    {!state.available && <p className="text-muted-foreground">{state.message}</p>}
    {explain.isPending && <p className="text-muted-foreground">Rédaction en cours… cela peut prendre jusqu’à une minute.</p>}
    {explain.isError && <p className="text-destructive">{errorText(explain.error)}</p>}
    {explain.data && <>
      <AiDisclaimer text={explain.data.disclaimer} model={explain.data.model} generatedAt={explain.data.generatedAt} />
      {explain.data.explanations.length === 0 && <p className="text-muted-foreground">L’assistant n’a fourni aucune explication exploitable.</p>}
      {explain.data.explanations.map((item) => <article key={item.key} className="rounded-md bg-muted/40 p-2.5">
        <p className="font-medium">{titleOf(item.key)}</p>
        <p className="mt-1">{item.explanation}</p>
        {item.toCheck.length > 0 && <><p className="mt-1.5 text-xs font-semibold uppercase text-muted-foreground">À vérifier</p><ul className="list-disc pl-5">{item.toCheck.map((point, i) => <li key={i}>{point}</li>)}</ul></>}
      </article>)}
    </>}
  </div>
}
