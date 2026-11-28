import { useState } from "react"
import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts"
import { AlertTriangle, CalendarClock, Loader2, Microscope, Plus, Undo2 } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import {
  cd4Labels, formatLab, useCreateHivLab, useHivLabs, useRetractHivLab, viralLoadLabels, viralLoadStyles, type HivLabResult, type HivLabType, type HivLabs,
} from "@/hooks/use-hiv-labs"

const dateLabel = (value: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${value.slice(0, 10)}T12:00:00Z`))
const shortDate = (value: string) => new Intl.DateTimeFormat("fr-FR", { month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(`${value}T12:00:00Z`))
const today = () => new Date().toISOString().slice(0, 10)
/** Sur l'échelle logarithmique, une charge virale indétectable est placée à son seuil (20 copies/mL par défaut). */
const plotted = (row: HivLabResult) => row.belowDetection ? row.detectionLimit ?? 20 : Math.max(row.value ?? 1, 1)

const vlConfig = { value: { label: "Charge virale (copies/mL)", color: "var(--chart-1)" } } satisfies ChartConfig
const cd4Config = { value: { label: "CD4 (/µL)", color: "var(--chart-2)" } } satisfies ChartConfig

/** Biologie VIH : charge virale et CD4, leur évolution, l'échec virologique suspecté et la prochaine charge virale conseillée. */
export function HivLabsPanel({ patientId, readOnly }: { patientId: string; readOnly?: boolean }) {
  const query = useHivLabs(patientId)
  if (query.isLoading) return <Skeleton className="h-72 w-full" />
  if (query.isError || !query.data) return <Card><CardContent className="p-6 text-sm text-muted-foreground">Impossible de charger les résultats biologiques.</CardContent></Card>
  const { results } = query.data
  const valid = results.filter((row) => !row.retractedAt)
  const viralLoads = valid.filter((row) => row.type === "VIRAL_LOAD").reverse()
  const cd4s = valid.filter((row) => row.type === "CD4").reverse()

  return <div className="space-y-5">
    <LabSummaryCard data={query.data} />
    {!readOnly && <LabForm patientId={patientId} />}
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader><CardTitle className="text-base">Charge virale</CardTitle><CardDescription>Échelle logarithmique ; la ligne marque le seuil de 1000 copies/mL.</CardDescription></CardHeader>
        <CardContent>{viralLoads.length ? <ChartContainer config={vlConfig} className="aspect-auto h-[220px] w-full">
          <LineChart data={viralLoads.map((row) => ({ label: shortDate(row.sampledOn), value: plotted(row) }))} margin={{ left: 8, right: 12 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} />
            <YAxis scale="log" domain={[10, "auto"]} allowDataOverflow tickLine={false} axisLine={false} width={56} tickFormatter={(value: number) => new Intl.NumberFormat("fr-FR", { notation: "compact" }).format(value)} />
            <ReferenceLine y={1000} stroke="var(--destructive)" strokeDasharray="4 4" />
            <ChartTooltip content={<ChartTooltipContent />} />
            <Line dataKey="value" type="monotone" stroke="var(--color-value)" strokeWidth={2} dot={{ r: 4 }} />
          </LineChart>
        </ChartContainer> : <p className="py-10 text-center text-sm text-muted-foreground">Aucune charge virale enregistrée.</p>}</CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">CD4</CardTitle><CardDescription>La ligne marque 200/µL (maladie VIH avancée en dessous).</CardDescription></CardHeader>
        <CardContent>{cd4s.length ? <ChartContainer config={cd4Config} className="aspect-auto h-[220px] w-full">
          <LineChart data={cd4s.map((row) => ({ label: shortDate(row.sampledOn), value: row.value }))} margin={{ left: 8, right: 12 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} />
            <YAxis domain={[0, "auto"]} tickLine={false} axisLine={false} width={40} />
            <ReferenceLine y={200} stroke="var(--destructive)" strokeDasharray="4 4" />
            <ChartTooltip content={<ChartTooltipContent />} />
            <Line dataKey="value" type="monotone" stroke="var(--color-value)" strokeWidth={2} dot={{ r: 4 }} />
          </LineChart>
        </ChartContainer> : <p className="py-10 text-center text-sm text-muted-foreground">Aucun CD4 enregistré.</p>}</CardContent>
      </Card>
    </div>
    <Card>
      <CardHeader><CardTitle className="text-base">Tous les résultats</CardTitle></CardHeader>
      <CardContent>{results.length ? <ul className="divide-y rounded-xl border">
        {results.map((row) => <ResultRow key={row.id} row={row} patientId={patientId} readOnly={readOnly} />)}
      </ul> : <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Aucun résultat biologique enregistré.</p>}</CardContent>
    </Card>
  </div>
}

function ResultRow({ row, patientId, readOnly }: { row: HivLabResult; patientId: string; readOnly?: boolean }) {
  const retract = useRetractHivLab(patientId)
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState("")
  const submit = async () => {
    try {
      toast.success((await retract.mutateAsync({ resultId: row.id, reason: reason.trim() })).message)
      setOpen(false)
    } catch (error) {
      toast.error("Retrait impossible", { description: error instanceof Error ? error.message : "Réessayez." })
    }
  }
  return <li className="p-3 text-sm">
    <div className={`flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-4 ${row.retractedAt ? "text-muted-foreground" : ""}`}>
      <span className="w-28 shrink-0 text-muted-foreground">{dateLabel(row.sampledOn)}</span>
      <span className="w-28 shrink-0 font-medium">{row.type === "VIRAL_LOAD" ? "Charge virale" : "CD4"}</span>
      <span className={`flex-1 font-semibold tabular-nums ${row.retractedAt ? "line-through" : ""}`}>{formatLab(row)}</span>
      <span className="text-xs text-muted-foreground">{[row.laboratory, `saisi par ${row.enteredBy}`].filter(Boolean).join(" · ")}{row.notes ? ` — ${row.notes}` : ""}</span>
      {!readOnly && !row.retractedAt && !open && <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setOpen(true)}><Undo2 className="mr-1 size-3.5" />Saisi par erreur</Button>}
    </div>
    {row.retractedAt && <p className="mt-1 text-xs text-muted-foreground">Retiré le {dateLabel(row.retractedAt)}{row.retractedBy ? ` par ${row.retractedBy}` : ""} : {row.retractionReason}</p>}
    {open && <form className="mt-2 flex flex-col gap-2 sm:flex-row" onSubmit={(event) => { event.preventDefault(); void submit() }}>
      <Input autoFocus value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} placeholder="Motif : erreur de valeur, mauvais patient, doublon…" />
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant="destructive" disabled={retract.isPending || reason.trim().length < 3}>{retract.isPending && <Loader2 className="mr-1.5 size-4 animate-spin" />}Retirer</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Annuler</Button>
      </div>
    </form>}
  </li>
}

/** Dernière charge virale, derniers CD4 et calendrier ; utilisée aussi seule dans la vue d'ensemble du dossier. */
export function LabSummaryCard({ data, onOpen }: { data: HivLabs; onOpen?: () => void }) {
  const { viralLoad, cd4 } = data.summary
  if (onOpen && !viralLoad.latest && !cd4.latest && !viralLoad.nextDueOn) return null
  return <Card className={viralLoad.failureSuspected || cd4.status === "ADVANCED" ? "border-rose-300" : viralLoad.overdue ? "border-amber-300" : undefined}>
    <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 pb-3">
      <div>
        <CardTitle className="flex items-center gap-2 text-base"><Microscope className="size-4 text-teal-700" />Biologie VIH</CardTitle>
        <CardDescription>{data.arvStartedOn ? `Sous ARV depuis le ${dateLabel(data.arvStartedOn)}` : "Aucun traitement ARV enregistré"}</CardDescription>
      </div>
      {onOpen && <Button size="sm" variant="outline" onClick={onOpen}>Voir le détail</Button>}
    </CardHeader>
    <CardContent className="space-y-3">
      {viralLoad.failureSuspected && <p className="flex items-start gap-2 rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" />Échec virologique suspecté : deux charges virales consécutives au-dessus de 1000 copies/mL. Vérifier l’observance, puis envisager un changement de ligne (cause « échec thérapeutique »).
      </p>}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border p-3">
          <p className="text-xs text-muted-foreground">Dernière charge virale</p>
          {viralLoad.latest ? <>
            <p className="mt-1 text-lg font-bold tabular-nums">{formatLab(viralLoad.latest)}</p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">{viralLoad.status && <Badge variant="outline" className={viralLoadStyles[viralLoad.status]}>{viralLoadLabels[viralLoad.status]}</Badge>}<span className="text-xs text-muted-foreground">{dateLabel(viralLoad.latest.sampledOn)}</span></div>
          </> : <p className="mt-1 text-sm text-muted-foreground">Aucune</p>}
        </div>
        <div className="rounded-xl border p-3">
          <p className="text-xs text-muted-foreground">Derniers CD4</p>
          {cd4.latest ? <>
            <p className="mt-1 text-lg font-bold tabular-nums">{formatLab(cd4.latest)}</p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">{cd4.status && <Badge variant="outline" className={cd4.status === "ADVANCED" ? viralLoadStyles.UNSUPPRESSED : cd4.status === "LOW" ? viralLoadStyles.LOW_LEVEL : viralLoadStyles.UNDETECTABLE}>{cd4Labels[cd4.status]}</Badge>}<span className="text-xs text-muted-foreground">{dateLabel(cd4.latest.sampledOn)}</span></div>
          </> : <p className="mt-1 text-sm text-muted-foreground">Aucun</p>}
        </div>
        <div className={`rounded-xl border p-3 ${viralLoad.overdue ? "border-amber-300 bg-amber-50/60 dark:bg-amber-950/30" : ""}`}>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><CalendarClock className="size-3.5" />Prochaine charge virale</p>
          {viralLoad.nextDueOn ? <>
            <p className="mt-1 text-lg font-bold">{dateLabel(viralLoad.nextDueOn)}</p>
            <p className={`mt-1 text-xs ${viralLoad.overdue ? "font-semibold text-amber-700" : "text-muted-foreground"}`}>{viralLoad.overdue ? "En retard" : "6 mois après le début des ARV, puis 12 mois ; 3 mois si détectable"}</p>
          </> : <p className="mt-1 text-sm text-muted-foreground">Sans objet (pas d’ARV)</p>}
        </div>
      </div>
    </CardContent>
  </Card>
}

/** Résumé compact pour la vue d'ensemble : charge le résultat lui-même. */
export function HivLabsOverview({ patientId, onOpen }: { patientId: string; onOpen: () => void }) {
  const query = useHivLabs(patientId)
  return query.data ? <LabSummaryCard data={query.data} onOpen={onOpen} /> : null
}

function LabForm({ patientId }: { patientId: string }) {
  const create = useCreateHivLab(patientId)
  const [open, setOpen] = useState(false)
  const [type, setType] = useState<HivLabType>("VIRAL_LOAD")
  const [value, setValue] = useState("")
  const [below, setBelow] = useState(false)
  const [limit, setLimit] = useState("")
  const [sampledOn, setSampledOn] = useState(today())
  const [laboratory, setLaboratory] = useState("")
  const [notes, setNotes] = useState("")
  const undetectable = type === "VIRAL_LOAD" && below
  const valid = sampledOn && (undetectable || /^\d+$/.test(value.trim()))

  const submit = async () => {
    try {
      await create.mutateAsync({
        type, sampledOn, belowDetection: undetectable,
        ...(undetectable ? { value: null, detectionLimit: limit.trim() ? Number(limit) : null } : { value: Number(value) }),
        ...(laboratory.trim() ? { laboratory: laboratory.trim() } : {}), ...(notes.trim() ? { notes: notes.trim() } : {}),
      })
      toast.success("Résultat enregistré")
      setValue(""); setBelow(false); setLimit(""); setNotes(""); setOpen(false)
    } catch (error) {
      toast.error("Enregistrement impossible", { description: error instanceof Error ? error.message : "Vérifiez les champs." })
    }
  }

  if (!open) return <Button variant="outline" onClick={() => setOpen(true)}><Plus className="mr-1.5 size-4" />Ajouter un résultat (charge virale ou CD4)</Button>
  return <Card><CardContent className="p-4">
    <form className="grid gap-3 md:grid-cols-3" onSubmit={(event) => { event.preventDefault(); void submit() }}>
      <label className="grid gap-1.5 text-sm"><span className="font-medium">Examen *</span>
        <select className="h-9 rounded-lg border bg-background px-2" value={type} onChange={(event) => { setType(event.target.value as HivLabType); setBelow(false) }}>
          <option value="VIRAL_LOAD">Charge virale (copies/mL)</option><option value="CD4">CD4 (cellules/µL)</option>
        </select>
      </label>
      <label className="grid gap-1.5 text-sm"><span className="font-medium">Résultat {undetectable ? "" : "*"}</span>
        <Input inputMode="numeric" disabled={undetectable} value={undetectable ? "" : value} onChange={(event) => setValue(event.target.value.replace(/\s/g, ""))} placeholder={type === "VIRAL_LOAD" ? "ex. 12000" : "ex. 350"} />
      </label>
      <label className="grid gap-1.5 text-sm"><span className="font-medium">Date du prélèvement *</span>
        <Input type="date" max={today()} required value={sampledOn} onChange={(event) => setSampledOn(event.target.value)} />
      </label>
      {type === "VIRAL_LOAD" && <div className="flex flex-wrap items-center gap-3 text-sm md:col-span-3">
        <label className="flex items-center gap-2"><input type="checkbox" checked={below} onChange={(event) => setBelow(event.target.checked)} />Indétectable (sous le seuil du laboratoire)</label>
        {below && <label className="flex items-center gap-2">Seuil<Input className="h-8 w-24" inputMode="numeric" value={limit} onChange={(event) => setLimit(event.target.value.replace(/\D/g, ""))} placeholder="ex. 40" />copies/mL</label>}
      </div>}
      <label className="grid gap-1.5 text-sm"><span className="font-medium">Laboratoire</span><Input maxLength={255} value={laboratory} onChange={(event) => setLaboratory(event.target.value)} /></label>
      <label className="grid gap-1.5 text-sm md:col-span-2"><span className="font-medium">Note</span><Input maxLength={2000} value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
      <div className="flex gap-2 md:col-span-3">
        <Button type="submit" disabled={create.isPending || !valid}>{create.isPending && <Loader2 className="mr-1.5 size-4 animate-spin" />}Enregistrer</Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Annuler</Button>
      </div>
    </form>
  </CardContent></Card>
}
