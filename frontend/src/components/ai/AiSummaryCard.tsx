import { Loader2, Sparkles } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { errorText } from "@/lib/format"
import { useAiAvailability, useAiRecordSummary } from "@/hooks/use-ai"
import { AiDisclaimer } from "./AiDisclaimer"

/**
 * Synthèse IA du dossier pour préparer une consultation (P5). Lecture seule : rien n'est enregistré, aucune action n'est proposée.
 * Masquée si l'assistant n'est pas installé sur le serveur ; désactivée (avec le motif) sans consentement du patient.
 */
export function AiSummaryCard({ patientId }: { patientId: string }) {
  const availability = useAiAvailability(patientId)
  const summary = useAiRecordSummary(patientId)
  const state = availability.data
  if (!state || (!state.available && state.code === "AI_NOT_CONFIGURED")) return null

  return <Card>
    <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
      <CardTitle className="flex items-center gap-2"><Sparkles className="size-5 text-violet-700" />Synthèse IA pour la consultation</CardTitle>
      <Button type="button" variant="outline" size="sm" disabled={!state.available || summary.isPending} onClick={() => summary.mutate()}>
        {summary.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}{summary.data ? "Régénérer" : "Générer la synthèse"}
      </Button>
    </CardHeader>
    <CardContent className="space-y-3 text-sm">
      {!state.available && <p className="text-muted-foreground">{state.message}</p>}
      {state.available && !summary.data && !summary.isPending && !summary.isError && <p className="text-muted-foreground">Résumé du traitement, de l’observance, de la biologie et des points à aborder, rédigé par l’assistant d’IA installé sur le serveur à partir des données pseudonymisées du dossier.</p>}
      {summary.isPending && <p className="text-muted-foreground">Rédaction en cours… cela peut prendre jusqu’à une minute.</p>}
      {summary.isError && <p className="text-destructive">{errorText(summary.error)}</p>}
      {summary.data && <>
        <AiDisclaimer text={summary.data.disclaimer} model={summary.data.model} generatedAt={summary.data.generatedAt} />
        {summary.data.summary.sections.map((section, index) => <section key={index}>
          <h3 className="font-semibold">{section.title}</h3>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">{section.points.map((point, i) => <li key={i}>{point}</li>)}</ul>
        </section>)}
        {summary.data.summary.missingData.length > 0 && <section>
          <h3 className="font-semibold">Données absentes</h3>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">{summary.data.summary.missingData.map((item, i) => <li key={i}>{item}</li>)}</ul>
        </section>}
      </>}
    </CardContent>
  </Card>
}
