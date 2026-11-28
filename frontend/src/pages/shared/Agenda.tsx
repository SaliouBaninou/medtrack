import { useMemo, useState } from "react"
import { CalendarClock, CalendarX, ChevronLeft, ChevronRight, ClipboardCheck } from "lucide-react"
import { AppointmentRow } from "@/components/appointments/AppointmentsPanel"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { useAgenda } from "@/hooks/use-appointments"
import { useNow } from "@/hooks/use-now"

const DAY = 86_400_000
/** Lundi 00:00 (heure locale) de la semaine de `date`. */
const startOfWeek = (date: Date) => { const d = new Date(date); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d }
const dayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`

/**
 * Agenda du médecin (ses rendez-vous et ceux des patients qu'il suit) ou du psychologue (ses séances) :
 * semaine affichée jour par jour, et rendez-vous passés à clôturer, quelle que soit leur date.
 */
export default function Agenda({ basePath, psychologist = false }: { basePath: "/medecin" | "/psychologue"; psychologist?: boolean }) {
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()))
  const [tab, setTab] = useState<"week" | "toClose">("week")
  const weekEnd = useMemo(() => new Date(weekStart.getTime() + 7 * DAY), [weekStart])
  const week = useAgenda({ from: weekStart.toISOString(), to: weekEnd.toISOString(), status: "ALL" })
  const toClose = useAgenda({ status: "TO_CLOSE" })
  const counts = week.data?.counts ?? toClose.data?.counts
  const now = useNow()
  const days = Array.from({ length: 7 }, (_, index) => new Date(weekStart.getTime() + index * DAY))
  const byDay = new Map<string, NonNullable<typeof week.data>["appointments"]>()
  for (const item of week.data?.appointments ?? []) {
    const key = dayKey(new Date(item.scheduledAt))
    byDay.set(key, [...(byDay.get(key) ?? []), item])
  }
  const range = `${new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long" }).format(weekStart)} – ${new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" }).format(new Date(weekEnd.getTime() - DAY))}`
  const link = (patientId: string) => `${basePath}/patients/${patientId}/dossier?section=appointments`

  return <main className="space-y-6 px-4 py-6 md:px-8 lg:px-10">
    <header>
      <p className="text-sm font-medium text-teal-700 dark:text-teal-300">Suivi</p>
      <h1 className="mt-1 text-2xl font-extrabold tracking-tight md:text-3xl">Agenda</h1>
      <p className="mt-2 text-sm text-muted-foreground">{psychologist ? "Vos séances avec les patients qui vous sont reliés." : "Vos rendez-vous et ceux des patients que vous suivez. Planifiez un rendez-vous depuis le dossier du patient."}</p>
    </header>

    <section className="grid gap-4 sm:grid-cols-3">
      <Count icon={<CalendarClock className="size-5" />} label="Dans les 7 prochains jours" value={counts?.upcoming7} />
      <Count icon={<ClipboardCheck className="size-5" />} label="À clôturer" value={counts?.toClose} warn={Boolean(counts?.toClose)} />
      <Count icon={<CalendarX className="size-5" />} label="Manqués (30 jours)" value={counts?.missed30} warn={Boolean(counts?.missed30)} />
    </section>

    <div className="flex gap-2 border-b pb-2">
      <Button size="sm" variant={tab === "week" ? "default" : "ghost"} onClick={() => setTab("week")}>Semaine</Button>
      <Button size="sm" variant={tab === "toClose" ? "default" : "ghost"} onClick={() => setTab("toClose")}>À clôturer{counts?.toClose ? ` (${counts.toClose})` : ""}</Button>
    </div>

    {tab === "week" ? <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2"><Button variant="outline" size="icon" aria-label="Semaine précédente" onClick={() => setWeekStart(new Date(weekStart.getTime() - 7 * DAY))}><ChevronLeft /></Button><Button variant="outline" size="icon" aria-label="Semaine suivante" onClick={() => setWeekStart(new Date(weekStart.getTime() + 7 * DAY))}><ChevronRight /></Button><span className="font-semibold">{range}</span></div>
        <Button variant="ghost" size="sm" onClick={() => setWeekStart(startOfWeek(new Date()))}>Cette semaine</Button>
      </div>
      {week.isLoading ? <Skeleton className="h-64 w-full" /> : week.isError ? <p className="text-sm text-destructive">{week.error instanceof Error ? week.error.message : "Agenda indisponible."}</p> :
        <div className="space-y-4">{days.map((day) => {
          const items = byDay.get(dayKey(day)) ?? []
          const isToday = dayKey(day) === dayKey(new Date())
          return <section key={day.toISOString()} className="space-y-2">
            <h2 className={`text-sm font-semibold capitalize ${isToday ? "text-teal-700 dark:text-teal-300" : ""}`}>{new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" }).format(day)}{isToday ? " · aujourd’hui" : ""}</h2>
            {items.length ? items.map((item) => <AppointmentRow key={item.id} item={item} now={now} showPatient patientLink={link(item.patientId)} psychologistOnly={psychologist} />) : <p className="text-xs text-muted-foreground">Aucun rendez-vous.</p>}
          </section>
        })}</div>}
    </> : toClose.isLoading ? <Skeleton className="h-40 w-full" /> : toClose.isError ? <p className="text-sm text-destructive">Liste indisponible.</p> : toClose.data?.appointments.length
      ? <div className="space-y-2">{toClose.data.appointments.map((item) => <AppointmentRow key={item.id} item={item} now={now} showPatient patientLink={link(item.patientId)} psychologistOnly={psychologist} />)}</div>
      : <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">Tous les rendez-vous passés sont clôturés.</CardContent></Card>}
  </main>
}

function Count({ icon, label, value, warn }: { icon: React.ReactNode; label: string; value: number | undefined; warn?: boolean }) {
  return <Card><CardContent className="flex items-center gap-3 p-4"><span className={`flex size-10 items-center justify-center rounded-xl ${warn ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200" : "bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300"}`}>{icon}</span><div><p className="text-sm text-muted-foreground">{label}</p><p className="text-2xl font-extrabold tabular-nums">{value ?? "—"}</p></div></CardContent></Card>
}
