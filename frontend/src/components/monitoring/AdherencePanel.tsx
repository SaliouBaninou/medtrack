import { useState } from "react"
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"
import { Activity, BellRing, CheckCircle2, Loader2, Pill } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { AlertItem } from "@/components/monitoring/AlertItem"
import {
  percent, reasonLabels, severityStyles, sideEffectSeverityLabels, usePatientAdherence, usePatientAlerts, usePatientSideEffects, useReviewSideEffect, type SideEffectReport,
} from "@/hooks/use-monitoring"

const chartConfig = {
  taken: { label: "À l’heure", color: "var(--color-teal-600, #0d9488)" },
  takenLate: { label: "En retard", color: "var(--color-amber-500, #f59e0b)" },
  notTaken: { label: "Non prise", color: "var(--color-rose-600, #e11d48)" },
  missed: { label: "Sans réponse", color: "var(--color-slate-400, #94a3b8)" },
} satisfies ChartConfig

const shortDate = (date: string) => new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`))
const dateLabel = (value: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(value))

/** Onglet « Observance » du dossier : chiffres, courbe par jour, motifs, effets indésirables déclarés et alertes. */
export function AdherencePanel({ patientId, readOnly }: { patientId: string; readOnly: boolean }) {
  const [days, setDays] = useState(14)
  const adherence = usePatientAdherence(patientId, days)
  const sideEffects = usePatientSideEffects(patientId)
  const alerts = usePatientAlerts(patientId)
  const data = adherence.data

  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted-foreground">Observance = prises effectuées (à l’heure ou en retard) / prises prévues dont le sort est connu.</p>
      <div className="flex gap-1 rounded-lg border p-1" role="group" aria-label="Période">
        {[7, 14, 30].map((value) => <button key={value} type="button" aria-pressed={days === value} onClick={() => setDays(value)} className={`rounded-md px-3 py-1 text-sm ${days === value ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>{value} j</button>)}
      </div>
    </div>

    {adherence.isLoading ? <Skeleton className="h-72 w-full" />
      : adherence.isError || !data ? <Card><CardContent className="p-6 text-sm text-destructive">Impossible de calculer l’observance.</CardContent></Card>
        : <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Observance 7 jours" value={percent(data.week.rate)} hint={`${data.week.taken + data.week.takenLate} / ${data.week.evaluated} prises`} />
            <Stat label={`Observance ${days} jours`} value={percent(data.period.rate)} hint={`${data.period.taken + data.period.takenLate} / ${data.period.evaluated} prises`} />
            <Stat label="Ponctualité" value={percent(data.period.onTimeRate)} hint="Prises dans la tolérance de 30 min" />
            <Stat label="Série en cours" value={data.streak ? `${data.streak} manquée${data.streak > 1 ? "s" : ""}` : "Aucune"} hint="Prises manquées d’affilée" alert={data.streak >= 3} />
          </div>
          {data.appointments && <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <Stat label={`Rendez-vous honorés (${days} j)`} value={String(data.appointments.completed)} hint="Clôturés comme honorés" />
            <Stat label={`Rendez-vous manqués (${days} j)`} value={String(data.appointments.missed)} hint="Le patient n’est pas venu" alert={data.appointments.missed > 0} />
            <Stat label="Prochain rendez-vous" value={data.appointments.next ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(data.appointments.next.scheduledAt)) : "Aucun"} hint={data.appointments.next ? new Intl.DateTimeFormat("fr-FR", { timeStyle: "short" }).format(new Date(data.appointments.next.scheduledAt)) : "Aucun rendez-vous planifié"} alert={!data.appointments.next} />
          </div>}

          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Activity className="size-4" />Prises par jour</CardTitle></CardHeader>
            <CardContent>
              {data.period.evaluated ? <ChartContainer config={chartConfig} className="aspect-auto h-[240px] w-full">
                <BarChart data={data.daily.map((day) => ({ ...day, label: shortDate(day.date) }))} margin={{ left: -20 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} />
                  <YAxis allowDecimals={false} tickLine={false} axisLine={false} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <ChartLegend content={<ChartLegendContent />} />
                  {(Object.keys(chartConfig) as (keyof typeof chartConfig)[]).map((key, index, keys) => <Bar key={key} dataKey={key} stackId="doses" fill={`var(--color-${key})`} radius={index === keys.length - 1 ? [4, 4, 0, 0] : 0} />)}
                </BarChart>
              </ChartContainer> : <p className="py-10 text-center text-sm text-muted-foreground">Aucune prise évaluable sur la période.</p>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Motifs de non-prise déclarés</CardTitle><CardDescription>Sur les {days} derniers jours ; un patient peut donner plusieurs motifs pour une même prise.</CardDescription></CardHeader>
            <CardContent>{data.reasons.length ? <ul className="space-y-2">{data.reasons.map((reason) => {
              const max = data.reasons[0]!.count
              return <li key={reason.code} className="flex items-center gap-3 text-sm"><span className="w-56 shrink-0">{reasonLabels[reason.code] ?? reason.code}</span><div className="h-2 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-rose-500" style={{ width: `${(reason.count / max) * 100}%` }} /></div><span className="w-8 text-right font-semibold tabular-nums">{reason.count}</span></li>
            })}</ul> : <p className="text-sm text-muted-foreground">Aucune non-prise déclarée sur la période.</p>}</CardContent>
          </Card>
        </>}

    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Pill className="size-4" />Effets indésirables déclarés par le patient</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {sideEffects.isLoading ? <Skeleton className="h-20 w-full" />
          : sideEffects.data?.reports.length ? sideEffects.data.reports.map((report) => <SideEffectItem key={report.id} report={report} patientId={patientId} readOnly={readOnly} />)
            : <p className="text-sm text-muted-foreground">Aucune déclaration.</p>}
      </CardContent>
    </Card>

    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2 text-base"><BellRing className="size-4" />Alertes</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {alerts.isLoading ? <Skeleton className="h-20 w-full" />
          : alerts.data?.alerts.length ? alerts.data.alerts.map((alert) => <AlertItem key={alert.id} alert={alert} readOnly={readOnly} />)
            : <p className="text-sm text-muted-foreground">Aucune alerte pour ce patient.</p>}
      </CardContent>
    </Card>
  </div>
}

function Stat({ label, value, hint, alert }: { label: string; value: string; hint: string; alert?: boolean }) {
  return <Card><CardContent className="p-4">
    <p className="text-sm text-muted-foreground">{label}</p>
    <p className={`mt-1 text-2xl font-extrabold tabular-nums ${alert ? "text-rose-600" : ""}`}>{value}</p>
    <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
  </CardContent></Card>
}

function SideEffectItem({ report, patientId, readOnly }: { report: SideEffectReport; patientId: string; readOnly: boolean }) {
  const review = useReviewSideEffect(patientId)
  const [note, setNote] = useState("")
  const tone = report.severity === "SEVERE" ? severityStyles.HIGH : report.severity === "MODERATE" ? severityStyles.MEDIUM : severityStyles.LOW

  const submit = async () => {
    try {
      const result = await review.mutateAsync({ reportId: report.id, note: note.trim() || undefined })
      toast.success(result.message); setNote("")
    } catch (error) {
      toast.error("Action impossible", { description: error instanceof Error ? error.message : "Réessayez." })
    }
  }

  return <article className="rounded-xl border p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2"><Badge variant="outline" className={tone}>{sideEffectSeverityLabels[report.severity]}</Badge><span className="text-sm font-medium">{report.medicationName ?? "Médicament non précisé"}</span></div>
      {report.status === "REVIEWED" ? <Badge variant="secondary"><CheckCircle2 className="mr-1 size-3" />Examinée</Badge> : <Badge variant="outline">À examiner</Badge>}
    </div>
    <p className="mt-2 whitespace-pre-wrap text-sm">{report.description}</p>
    <p className="mt-1 text-xs text-muted-foreground">Déclarée le {dateLabel(report.createdAt)}{report.startedOn ? ` · depuis le ${dateLabel(report.startedOn)}` : ""}</p>
    {report.status === "REVIEWED" && report.doctorNote && <p className="mt-2 rounded-lg bg-muted/60 p-2 text-sm"><strong>Note :</strong> {report.doctorNote}{report.reviewerName ? ` — ${report.reviewerName}` : ""}</p>}
    {!readOnly && report.status === "NEW" && <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={(event) => { event.preventDefault(); void submit() }}>
      <Input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Note (facultative) : conduite à tenir, ajustement prévu…" maxLength={2000} />
      <Button type="submit" size="sm" disabled={review.isPending}>{review.isPending ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <CheckCircle2 className="mr-1.5 size-4" />}Marquer examinée</Button>
    </form>}
  </article>
}
