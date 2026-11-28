import { useState } from "react"
import { AlertTriangle, CircleHelp, FlaskConical, Leaf, Loader2, Plus, ShieldCheck, Square } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import {
  findingSeverityLabels, intakeCategoryLabels, intakeCategoryShort, intakeFrequencyLabels, useCreateIntake, useIntakeSuggestions,
  useOtherIntakes, useStopIntake, type IntakeCategory, type IntakeFinding, type IntakeFrequency, type IntakeSuggestion,
} from "@/hooks/use-other-intakes"

const dateLabel = (value: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(value))
const findingTone = (finding: IntakeFinding) => finding.requiresJustification
  ? "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
  : finding.severity === "PRECAUTION"
    ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
    : "border-slate-300 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"

/** Ce que le patient prend en plus de ses ordonnances, et l'analyse permanente des interactions avec ses traitements. */
export function OtherIntakesPanel({ patientId, readOnly }: { patientId: string; readOnly?: boolean }) {
  const query = useOtherIntakes(patientId)
  const stop = useStopIntake(patientId)
  const [showStopped, setShowStopped] = useState(false)
  if (query.isLoading) return <Skeleton className="h-64 w-full" />
  if (query.isError || !query.data) return <Card><CardContent className="p-6 text-sm text-muted-foreground">Impossible de charger les prises déclarées.</CardContent></Card>
  const { intakes, analysis } = query.data
  const active = intakes.filter((intake) => !intake.stoppedOn)
  const shown = showStopped ? intakes : active

  const stopIntake = async (id: string) => {
    try { toast.success((await stop.mutateAsync(id)).message) } catch (error) { toast.error("Action impossible", { description: error instanceof Error ? error.message : "Réessayez." }) }
  }

  return <div className="space-y-5">
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><FlaskConical className="size-5 text-teal-700" />Interactions avec ce que le patient prend en plus</CardTitle>
        <CardDescription>{analysis.disclaimer}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {analysis.findings.length === 0
          ? <p className="flex items-center gap-2 rounded-lg border border-dashed p-4 text-sm text-muted-foreground"><ShieldCheck className="size-4 text-teal-700" />Aucune interaction trouvée dans la base pour les prises en cours.</p>
          : analysis.findings.map((finding) => <article key={finding.key} className="rounded-xl border p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className={findingTone(finding)}>{findingSeverityLabels[finding.severity] ?? finding.severity}</Badge>
              <p className="font-semibold">{finding.medications.join(" + ")}</p>
              {finding.reviewStatus === "PENDING_REVIEW" && <Badge variant="outline" className="font-normal">Information non encore validée</Badge>}
            </div>
            <p className="mt-2 text-sm">{finding.description}</p>
            {finding.recommendation && <p className="mt-1 text-sm text-teal-800 dark:text-teal-300">Conduite à tenir : {finding.recommendation}</p>}
            {finding.source && <p className="mt-1 text-xs text-muted-foreground">Source : {[finding.source.name, finding.source.publisher, finding.source.reference].filter(Boolean).join(" · ")}</p>}
          </article>)}
        {analysis.unrecognized.length > 0 && <p className="flex items-start gap-2 rounded-lg border border-amber-300/70 bg-amber-50/60 p-3 text-sm dark:bg-amber-950/30">
          <CircleHelp className="mt-0.5 size-4 shrink-0 text-amber-700" />
          <span>Non reconnues par la base, donc non analysées : {analysis.unrecognized.join(", ")}. À vérifier avec le patient.</span>
        </p>}
      </CardContent>
    </Card>

    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2"><Leaf className="size-5 text-teal-700" />Prises déclarées</CardTitle>
          <CardDescription>Plantes, médicaments sans ordonnance, compléments, alcool : {active.length} en cours.</CardDescription>
        </div>
        {intakes.length > active.length && <Button size="sm" variant="ghost" onClick={() => setShowStopped((value) => !value)}>{showStopped ? "Masquer les arrêtées" : `Voir les arrêtées (${intakes.length - active.length})`}</Button>}
      </CardHeader>
      <CardContent className="space-y-4">
        {shown.length === 0
          ? <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Le patient n’a rien déclaré en dehors de ses ordonnances.</p>
          : <ul className="divide-y rounded-xl border">
            {shown.map((intake) => <li key={intake.id} className={`flex flex-col gap-2 p-4 sm:flex-row sm:items-center ${intake.stoppedOn ? "opacity-60" : ""}`}>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {intake.attention && <AlertTriangle className="size-4 text-rose-600" aria-label="Interaction détectée" />}
                  {intake.name}
                  <Badge variant="secondary" className="font-normal">{intakeCategoryShort[intake.category]}</Badge>
                  {!intake.recognizedAs && <Badge variant="outline" className="font-normal text-amber-700">Non reconnue</Badge>}
                </p>
                <p className="text-sm text-muted-foreground">
                  {intakeFrequencyLabels[intake.frequency]}
                  {intake.recognizedAs && intake.recognizedAs.toLowerCase() !== intake.name.toLowerCase() ? ` · reconnue : ${intake.recognizedAs}` : ""}
                  {intake.startedOn ? ` · depuis le ${dateLabel(intake.startedOn)}` : ""}
                  {` · déclarée ${intake.declaredByPatient ? "par le patient" : `par ${intake.declaredBy}`} le ${dateLabel(intake.createdAt)}`}
                </p>
                {intake.details && <p className="mt-1 text-sm">{intake.details}</p>}
              </div>
              {intake.stoppedOn
                ? <Badge variant="outline" className="self-start sm:self-center">Arrêtée le {dateLabel(intake.stoppedOn)}</Badge>
                : !readOnly && <Button size="sm" variant="outline" disabled={stop.isPending} onClick={() => void stopIntake(intake.id)}><Square className="mr-1.5 size-3.5" />Indiquer l’arrêt</Button>}
            </li>)}
          </ul>}
        {!readOnly && <IntakeForm patientId={patientId} />}
      </CardContent>
    </Card>
  </div>
}

/** Saisie par le médecin en consultation, avec suggestions issues de la base pour que la prise soit analysée. */
function IntakeForm({ patientId }: { patientId: string }) {
  const create = useCreateIntake(patientId)
  const [open, setOpen] = useState(false)
  const [category, setCategory] = useState<IntakeCategory>("PLANT")
  const [name, setName] = useState("")
  const [picked, setPicked] = useState<IntakeSuggestion | null>(null)
  const [frequency, setFrequency] = useState<IntakeFrequency>("DAILY")
  const [details, setDetails] = useState("")
  const suggestions = useIntakeSuggestions(category, name)

  const reset = () => { setName(""); setPicked(null); setDetails(""); setFrequency("DAILY") }
  const submit = async () => {
    try {
      const result = await create.mutateAsync({
        category, name: name.trim(), frequency, ...(details.trim() ? { details: details.trim() } : {}),
        ...(picked ? { ingredientId: picked.ingredientId, medicationId: picked.medicationId } : {}),
      })
      if (result.attention) toast.warning("Prise enregistrée : interaction détectée", { description: "Voir l’analyse ci-dessus." })
      else toast.success(result.recognized ? "Prise enregistrée" : "Prise enregistrée, mais non reconnue par la base : elle ne sera pas analysée.")
      reset(); setOpen(false)
    } catch (error) {
      toast.error("Enregistrement impossible", { description: error instanceof Error ? error.message : "Vérifiez les champs." })
    }
  }

  if (!open) return <Button variant="outline" onClick={() => setOpen(true)}><Plus className="mr-1.5 size-4" />Ajouter une prise déclarée en consultation</Button>
  const list = (suggestions.data?.suggestions ?? []).filter((item) => !picked || item.label !== picked.label).slice(0, 8)

  return <form className="grid gap-3 rounded-xl border p-4 md:grid-cols-2" onSubmit={(event) => { event.preventDefault(); void submit() }}>
    <label className="grid gap-1.5 text-sm"><span className="font-medium">Type *</span>
      <select className="h-9 rounded-lg border bg-background px-2" value={category} onChange={(event) => { setCategory(event.target.value as IntakeCategory); setPicked(null) }}>
        {(Object.keys(intakeCategoryLabels) as IntakeCategory[]).map((key) => <option key={key} value={key}>{intakeCategoryLabels[key]}</option>)}
      </select>
    </label>
    <label className="grid gap-1.5 text-sm"><span className="font-medium">Fréquence *</span>
      <select className="h-9 rounded-lg border bg-background px-2" value={frequency} onChange={(event) => setFrequency(event.target.value as IntakeFrequency)}>
        {(Object.keys(intakeFrequencyLabels) as IntakeFrequency[]).map((key) => <option key={key} value={key}>{intakeFrequencyLabels[key]}</option>)}
      </select>
    </label>
    <div className="grid gap-1.5 text-sm md:col-span-2">
      <label className="font-medium" htmlFor="intake-name">Nom *</label>
      <Input id="intake-name" required minLength={2} maxLength={255} value={name} placeholder={category === "SELF_MEDICATION" ? "Nom du médicament" : "Nom de la plante, du produit…"} onChange={(event) => { setName(event.target.value); setPicked(null) }} />
      {picked
        ? <p className="text-xs text-teal-700">Rattachée à la base : {picked.label} — elle sera analysée.</p>
        : list.length > 0 && <div className="flex flex-wrap gap-1.5">{list.map((item) => <button key={`${item.ingredientId}${item.medicationId}`} type="button" title={item.detail ?? undefined}
          className="rounded-full border px-2.5 py-1 text-xs hover:bg-muted" onClick={() => { setPicked(item); setName(item.label) }}>{item.label}</button>)}</div>}
    </div>
    <label className="grid gap-1.5 text-sm md:col-span-2"><span className="font-medium">Précisions</span>
      <textarea className="min-h-16 rounded-lg border bg-background px-3 py-2" maxLength={1000} value={details} onChange={(event) => setDetails(event.target.value)} placeholder="Quantité, préparation, motif…" />
    </label>
    <div className="flex gap-2 md:col-span-2">
      <Button type="submit" disabled={create.isPending || name.trim().length < 2}>{create.isPending && <Loader2 className="mr-1.5 size-4 animate-spin" />}Enregistrer</Button>
      <Button type="button" variant="ghost" onClick={() => { reset(); setOpen(false) }}>Annuler</Button>
    </div>
  </form>
}

/** Résumé pour la vue d'ensemble du dossier. */
export function OtherIntakesSummary({ patientId, onOpen }: { patientId: string; onOpen: () => void }) {
  const query = useOtherIntakes(patientId)
  const active = query.data?.intakes.filter((intake) => !intake.stoppedOn) ?? []
  if (!active.length) return null
  const findings = query.data?.analysis.findings ?? []
  const serious = findings.some((finding) => finding.requiresJustification)
  return <Card className={findings.length ? (serious ? "border-rose-300" : "border-amber-300") : undefined}>
    <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
      <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${findings.length ? "bg-rose-50 text-rose-700 dark:bg-rose-950/40" : "bg-teal-50 text-teal-700 dark:bg-teal-950/40"}`}>
        {findings.length ? <AlertTriangle className="size-4" /> : <Leaf className="size-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Prend aussi : {active.map((intake) => intake.name).join(", ")}</p>
        <p className="text-sm text-muted-foreground">{findings.length ? `${findings.length} interaction${findings.length > 1 ? "s" : ""} possible${findings.length > 1 ? "s" : ""} avec ses traitements` : "Aucune interaction trouvée dans la base"}</p>
      </div>
      <Button size="sm" variant="outline" onClick={onOpen}>Voir le détail</Button>
    </CardContent>
  </Card>
}
