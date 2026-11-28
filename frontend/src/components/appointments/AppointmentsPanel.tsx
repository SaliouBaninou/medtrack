import { useState, type FormEvent } from "react"
import { Link } from "react-router"
import { CalendarClock, CalendarPlus, CheckCircle2, Loader2, MapPin, UserX, XCircle } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
  APPOINTMENT_STATUS, APPOINTMENT_TYPES, appointmentTypeLabel, useCreateAppointment, usePatientAppointments, useSetAppointmentStatus, useUpdateAppointment,
  type Appointment, type AppointmentType,
} from "@/hooks/use-appointments"
import { useNow } from "@/hooks/use-now"

const errorText = (error: unknown) => error instanceof Error ? error.message : "Réessayez."
const pad = (value: number) => String(value).padStart(2, "0")
const toLocalInput = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
const dateTime = (value: string) => new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(value))
const EARLY_MS = 60 * 60_000
const statusVariant = { SCHEDULED: "secondary", COMPLETED: "outline", MISSED: "destructive", CANCELLED: "outline" } as const

/** Dossier patient : rendez-vous à venir et passés, planification et clôture. */
export function AppointmentsPanel({ patientId, canCreate, psychologistOnly }: { patientId: string; canCreate: boolean; psychologistOnly: boolean }) {
  const query = usePatientAppointments(patientId)
  const [creating, setCreating] = useState(false)
  const now = useNow()
  const items = query.data?.appointments ?? []
  const upcoming = items.filter((item) => item.status === "SCHEDULED" && !item.needsClosing)
  const toClose = items.filter((item) => item.needsClosing)
  const past = items.filter((item) => item.status !== "SCHEDULED").sort((a, b) => new Date(b.scheduledAt).getTime() - new Date(a.scheduledAt).getTime())

  return <Card><CardHeader className="flex flex-row items-center justify-between gap-3"><CardTitle className="flex items-center gap-2"><CalendarClock className="size-5" />Rendez-vous</CardTitle>{canCreate && <Button size="sm" onClick={() => setCreating(true)}><CalendarPlus className="mr-1.5 size-4" />Planifier</Button>}</CardHeader>
    <CardContent className="space-y-5">
      {query.isLoading ? <Skeleton className="h-24 w-full" /> : query.isError ? <p className="text-sm text-destructive">{errorText(query.error)}</p> : <>
        {toClose.length > 0 && <section className="space-y-2"><h3 className="text-sm font-semibold text-amber-700 dark:text-amber-300">À clôturer ({toClose.length})</h3>{toClose.map((item) => <AppointmentRow key={item.id} item={item} now={now} psychologistOnly={psychologistOnly} />)}</section>}
        <section className="space-y-2"><h3 className="text-sm font-semibold">À venir</h3>{upcoming.length ? upcoming.map((item) => <AppointmentRow key={item.id} item={item} now={now} psychologistOnly={psychologistOnly} />) : <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">Aucun rendez-vous à venir.</p>}</section>
        {past.length > 0 && <section className="space-y-2"><h3 className="text-sm font-semibold">Historique</h3>{past.map((item) => <AppointmentRow key={item.id} item={item} now={now} psychologistOnly={psychologistOnly} />)}</section>}
      </>}
    </CardContent>
    {creating && <AppointmentDialog patientId={patientId} psychologistOnly={psychologistOnly} onClose={() => setCreating(false)} />}
  </Card>
}

/** Une ligne de rendez-vous avec ses actions (honoré, manqué, déplacer, annuler, corriger). `showPatient` : vue agenda. */
export function AppointmentRow({ item, now, showPatient, patientLink, psychologistOnly = false }: { item: Appointment; now: number; showPatient?: boolean; patientLink?: string; psychologistOnly?: boolean }) {
  const setStatus = useSetAppointmentStatus()
  const [editing, setEditing] = useState(false)
  const [asking, setAsking] = useState<null | "CANCELLED" | "COMPLETED" | "MISSED">(null)
  const [note, setNote] = useState("")
  const started = new Date(item.scheduledAt).getTime() - EARLY_MS <= now
  const correcting = item.status === "COMPLETED" || item.status === "MISSED"

  const run = (status: "COMPLETED" | "MISSED" | "CANCELLED", withNote?: string) => setStatus.mutateAsync({ patientId: item.patientId, id: item.id, status, ...(withNote ? { note: withNote } : {}) })
    .then((result) => { toast.success(result.message); setAsking(null); setNote("") }, (error) => toast.error("Action impossible", { description: errorText(error) }))
  // Annulation et correction d'une clôture : motif obligatoire.
  const act = (status: "COMPLETED" | "MISSED" | "CANCELLED") => { if (status === "CANCELLED" || correcting) { setNote(""); setAsking(status) } else void run(status) }

  return <article className={`rounded-xl border p-3 text-sm ${item.needsClosing ? "border-amber-300 bg-amber-50/50 dark:bg-amber-950/20" : ""}`}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <p className="font-semibold">{dateTime(item.scheduledAt)} · {item.durationMinutes} min</p>
        <p className="text-muted-foreground">{appointmentTypeLabel(item.type)} · {item.professionalName}{showPatient && item.patientName ? <> · {patientLink ? <Link className="font-medium text-teal-700 hover:underline" to={patientLink}>{item.patientName}</Link> : item.patientName}</> : null}</p>
        {item.location && <p className="flex items-center gap-1 text-muted-foreground"><MapPin className="size-3.5" />{item.location}</p>}
        {item.reason && <p className="mt-1">{item.reason}</p>}
        {item.statusNote && <p className="mt-1 text-xs text-muted-foreground">Note : {item.statusNote}</p>}
      </div>
      <Badge variant={item.needsClosing ? "outline" : statusVariant[item.status]}>{item.needsClosing ? "À clôturer" : APPOINTMENT_STATUS[item.status]}</Badge>
    </div>
    {item.canManage && item.status !== "CANCELLED" && <div className="mt-2 flex flex-wrap gap-2">
      {item.status === "SCHEDULED" && started && <><Button size="sm" variant="outline" disabled={setStatus.isPending} onClick={() => act("COMPLETED")}><CheckCircle2 className="mr-1.5 size-4" />Honoré</Button><Button size="sm" variant="outline" disabled={setStatus.isPending} onClick={() => act("MISSED")}><UserX className="mr-1.5 size-4" />Manqué</Button></>}
      {item.status === "SCHEDULED" && <><Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Déplacer / modifier</Button><Button size="sm" variant="ghost" className="text-rose-600" onClick={() => act("CANCELLED")}><XCircle className="mr-1.5 size-4" />Annuler</Button></>}
      {item.status === "COMPLETED" && <Button size="sm" variant="ghost" onClick={() => act("MISSED")}>Corriger : manqué</Button>}
      {item.status === "MISSED" && <Button size="sm" variant="ghost" onClick={() => act("COMPLETED")}>Corriger : honoré</Button>}
    </div>}
    {asking && <form className="mt-2 flex flex-col gap-2 sm:flex-row" onSubmit={(event) => { event.preventDefault(); void run(asking, note.trim()) }}>
      <Input autoFocus required minLength={3} value={note} onChange={(event) => setNote(event.target.value)} placeholder={asking === "CANCELLED" ? "Motif de l’annulation" : "Motif de la correction"} aria-label="Motif" />
      <Button type="submit" size="sm" disabled={setStatus.isPending || note.trim().length < 3}>{setStatus.isPending && <Loader2 className="mr-1.5 size-4 animate-spin" />}Confirmer</Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(null)}>Retour</Button>
    </form>}
    {editing && <AppointmentDialog patientId={item.patientId} psychologistOnly={psychologistOnly} existing={item} onClose={() => setEditing(false)} />}
  </article>
}

/** Planifier (ou déplacer / modifier) un rendez-vous. Un psychologue ne planifie que des séances psychologiques. */
function AppointmentDialog({ patientId, psychologistOnly, existing, onClose }: { patientId: string; psychologistOnly: boolean; existing?: Appointment; onClose: () => void }) {
  const create = useCreateAppointment(patientId)
  const update = useUpdateAppointment()
  const [form, setForm] = useState(() => {
    const tomorrow = new Date(Date.now() + 86_400_000); tomorrow.setHours(9, 0, 0, 0)
    return {
    type: (existing?.type ?? (psychologistOnly ? "PSYCHOLOGICAL" : "FOLLOW_UP")) as AppointmentType,
    scheduledAt: toLocalInput(existing ? new Date(existing.scheduledAt) : tomorrow),
    durationMinutes: String(existing?.durationMinutes ?? 30), location: existing?.location ?? "", reason: existing?.reason ?? "",
    }
  })
  const set = (key: keyof typeof form, value: string) => setForm((current) => ({ ...current, [key]: value }))
  const busy = create.isPending || update.isPending
  const types = psychologistOnly ? APPOINTMENT_TYPES.filter(([id]) => id === "PSYCHOLOGICAL") : APPOINTMENT_TYPES

  async function submit(event: FormEvent) {
    event.preventDefault()
    const data = { type: form.type, scheduledAt: new Date(form.scheduledAt).toISOString(), durationMinutes: Number(form.durationMinutes), location: form.location.trim(), reason: form.reason.trim() }
    try {
      const result = existing
        ? await update.mutateAsync({ patientId, id: existing.id, ...data, location: data.location || null, reason: data.reason || null })
        : await create.mutateAsync({ ...data, location: data.location || undefined, reason: data.reason || undefined })
      toast.success(result.message)
      onClose()
    } catch (error) { toast.error(existing ? "Modification impossible" : "Planification impossible", { description: errorText(error) }) }
  }

  return <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
    <DialogContent className="sm:max-w-lg">
      <DialogHeader><DialogTitle>{existing ? "Modifier le rendez-vous" : "Planifier un rendez-vous"}</DialogTitle><DialogDescription>Le patient voit ses rendez-vous dans l’application et reçoit un rappel.</DialogDescription></DialogHeader>
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => void submit(event)}>
        <label className="grid gap-1.5 text-sm sm:col-span-2"><span className="font-medium">Type *</span><select className="h-9 rounded-lg border bg-background px-2" value={form.type} onChange={(event) => set("type", event.target.value)}>{types.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <label className="grid gap-1.5 text-sm"><span className="font-medium">Date et heure *</span><Input type="datetime-local" required value={form.scheduledAt} onChange={(event) => set("scheduledAt", event.target.value)} /></label>
        <label className="grid gap-1.5 text-sm"><span className="font-medium">Durée (min) *</span><Input type="number" min={5} max={480} step={5} required value={form.durationMinutes} onChange={(event) => set("durationMinutes", event.target.value)} /></label>
        <label className="grid gap-1.5 text-sm sm:col-span-2"><span className="font-medium">Lieu</span><Input maxLength={255} value={form.location} onChange={(event) => set("location", event.target.value)} placeholder="Ex. Consultation VIH, bureau 3" /></label>
        <label className="grid gap-1.5 text-sm sm:col-span-2"><span className="font-medium">Motif</span><textarea className="min-h-16 rounded-lg border bg-background px-3 py-2" maxLength={2000} value={form.reason} onChange={(event) => set("reason", event.target.value)} /></label>
        <DialogFooter className="sm:col-span-2"><Button type="button" variant="outline" onClick={onClose}>Annuler</Button><Button type="submit" disabled={busy}>{busy && <Loader2 className="mr-2 size-4 animate-spin" />}{existing ? "Enregistrer" : "Planifier"}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
