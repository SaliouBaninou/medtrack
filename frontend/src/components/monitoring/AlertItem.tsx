import { useState } from "react"
import { Link } from "react-router"
import { AlertTriangle, CalendarX, CheckCircle2, FlaskConical, Hand, Loader2, Microscope, Pill, ShieldAlert, TrendingDown } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { severityLabels, severityStyles, useUpdateAlert, type Alert } from "@/hooks/use-monitoring"

const typeIcons = { CONSECUTIVE_MISSED: AlertTriangle, LOW_ADHERENCE: TrendingDown, SIDE_EFFECT: Pill, INTERACTION: FlaskConical, VIROLOGICAL: Microscope, LOW_CD4: ShieldAlert, MISSED_APPOINTMENT: CalendarX } as const
const dateTime = (value: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value))

/** Une alerte, avec « Prendre en charge » et « Clôturer » (note facultative) pour le médecin. */
export function AlertItem({ alert, showPatient, readOnly }: { alert: Alert; showPatient?: boolean; readOnly?: boolean }) {
  const update = useUpdateAlert()
  const [resolving, setResolving] = useState(false)
  const [note, setNote] = useState("")
  const Icon = typeIcons[alert.type]

  const act = async (action: "ACKNOWLEDGE" | "RESOLVE") => {
    try {
      const result = await update.mutateAsync({ id: alert.id, action, note: note.trim() || undefined })
      toast.success(result.message)
      setResolving(false); setNote("")
    } catch (error) {
      toast.error("Action impossible", { description: error instanceof Error ? error.message : "Réessayez." })
    }
  }

  return <article className="rounded-xl border p-4">
    <div className="flex items-start gap-3">
      <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg border ${severityStyles[alert.severity]}`}><Icon className="size-4" /></span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-semibold">{alert.title}</p>
          <Badge variant="outline" className={severityStyles[alert.severity]}>{severityLabels[alert.severity]}</Badge>
          {alert.status === "ACKNOWLEDGED" && <Badge variant="secondary">Prise en charge</Badge>}
          {alert.status === "RESOLVED" && <Badge variant="outline">Clôturée</Badge>}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          {showPatient && <><Link className="font-medium text-foreground hover:underline" to={`/medecin/patients/${alert.patientId}/dossier`}>{alert.patientName}</Link> · </>}
          {dateTime(alert.createdAt)}
        </p>
        <p className="mt-2 text-sm">{alert.message}</p>
        {(alert.type === "VIROLOGICAL" || alert.type === "LOW_CD4") && <Link className="mt-1 inline-block text-sm font-medium text-teal-700 hover:underline" to={`/medecin/patients/${alert.patientId}/dossier?section=labs`}>Voir la biologie VIH</Link>}
        {alert.type === "MISSED_APPOINTMENT" && <Link className="mt-1 inline-block text-sm font-medium text-teal-700 hover:underline" to={`/medecin/patients/${alert.patientId}/dossier?section=appointments`}>Voir les rendez-vous</Link>}
        {alert.type === "INTERACTION" && <Link className="mt-1 inline-block text-sm font-medium text-teal-700 hover:underline" to={`/medecin/patients/${alert.patientId}/dossier?section=intakes`}>Voir l’analyse des interactions</Link>}
        {alert.resolutionNote && alert.status === "RESOLVED" && <p className="mt-1 text-xs text-muted-foreground">Clôture : {alert.resolutionNote}</p>}

        {!readOnly && alert.status !== "RESOLVED" && (resolving
          ? <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={(event) => { event.preventDefault(); void act("RESOLVE") }}>
            <Input autoFocus value={note} onChange={(event) => setNote(event.target.value)} placeholder="Note de clôture (facultative) : patient appelé, traitement adapté…" maxLength={2000} />
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={update.isPending}>{update.isPending ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <CheckCircle2 className="mr-1.5 size-4" />}Clôturer</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setResolving(false)}>Annuler</Button>
            </div>
          </form>
          : <div className="mt-3 flex flex-wrap gap-2">
            {alert.status === "OPEN" && <Button size="sm" variant="outline" disabled={update.isPending} onClick={() => void act("ACKNOWLEDGE")}><Hand className="mr-1.5 size-4" />Prendre en charge</Button>}
            <Button size="sm" variant="outline" disabled={update.isPending} onClick={() => setResolving(true)}><CheckCircle2 className="mr-1.5 size-4" />Clôturer</Button>
          </div>)}
      </div>
    </div>
  </article>
}

/** Observance en barre colorée : vert ≥ 80 %, orange ≥ 50 %, rouge en dessous. */
export function AdherenceBar({ rate, evaluated }: { rate: number | null; evaluated?: number }) {
  if (rate === null) return <span className="text-sm text-muted-foreground">Pas encore de données</span>
  const color = rate >= 0.8 ? "bg-teal-600" : rate >= 0.5 ? "bg-amber-500" : "bg-rose-600"
  return <div className="flex min-w-32 items-center gap-2">
    <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full ${color}`} style={{ width: `${Math.round(rate * 100)}%` }} /></div>
    <span className="w-12 text-right text-sm font-semibold tabular-nums">{Math.round(rate * 100)} %</span>
    {evaluated !== undefined && <span className="hidden text-xs text-muted-foreground xl:inline">({evaluated})</span>}
  </div>
}
