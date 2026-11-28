import { ArrowRight, Waypoints } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { lineBadgeClass, lineChangeReasonLabels, usePatientTreatmentLines } from "@/hooks/use-prescriptions"

const dateLabel = (value: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(value))

/** Traitement ARV du patient (F07, F22) : ligne en vigueur, schéma actuel et historique des lignes avec leurs causes. */
export function ArvLineCard({ patientId, compact }: { patientId: string; compact?: boolean }) {
  const query = usePatientTreatmentLines(patientId)
  if (query.isLoading) return <Skeleton className="h-24 w-full" />
  const data = query.data
  if (query.isError || !data) return null
  if (!data.current) {
    return compact ? null : <Card><CardContent className="flex items-center gap-3 p-4 text-sm text-muted-foreground"><Waypoints className="size-4" />Aucun traitement antirétroviral enregistré pour ce patient.</CardContent></Card>
  }
  const { current } = data
  return <Card>
    <CardHeader className="pb-3">
      <CardTitle className="flex flex-wrap items-center gap-2 text-base"><Waypoints className="size-4" />Traitement ARV
        <Badge variant="outline" className={lineBadgeClass(current.line)}>Ligne {current.line}</Badge>
      </CardTitle>
      <CardDescription>Depuis le {dateLabel(current.since)}{current.regimen?.status === "PAUSED" ? " · traitement en pause" : ""}</CardDescription>
    </CardHeader>
    <CardContent className="space-y-3">
      {current.regimen
        ? <p className="text-sm font-medium">{current.regimen.medications.map((item) => item.inn || item.name).join(" + ")}</p>
        : <p className="text-sm text-muted-foreground">Aucune ordonnance ARV active : le dernier schéma est arrêté ou terminé.</p>}
      {!compact && data.history.length > 0 && <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Historique des lignes</p>
        <ol className="space-y-2 border-l pl-4">
          {data.history.map((entry) => <li key={entry.id} className="relative text-sm">
            <span className="absolute -left-[21px] top-1.5 size-2.5 rounded-full border-2 border-background bg-teal-600" />
            <p className="flex flex-wrap items-center gap-1.5 font-medium">
              {entry.fromLine ? <>Ligne {entry.fromLine}<ArrowRight className="size-3.5" />Ligne {entry.toLine}</> : <>Mise en place · ligne {entry.toLine}</>}
              {entry.reason !== "INITIAL" && <Badge variant="outline" className="font-normal">{lineChangeReasonLabels[entry.reason]}</Badge>}
            </p>
            <p className="text-xs text-muted-foreground">{dateLabel(entry.createdAt)} · {entry.decidedBy}{entry.note ? ` — ${entry.note}` : ""}</p>
          </li>)}
        </ol>
      </div>}
    </CardContent>
  </Card>
}
