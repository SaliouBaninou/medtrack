import { useState, type FormEvent } from "react"
import { AlertTriangle, Bug, Loader2, Pencil, Plus } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { RevisionHistoryButton, type CorrectionField } from "@/components/medical-record/EntryCorrection"
import { labelOf } from "@/hooks/use-hiv-diagnosis"
import {
  OI_CERTAINTIES, OI_CONDITIONS, OI_CONDITION_OPTIONS, OI_STATUSES, infectionName, useCreateInfection, useInfections, useRetractInfection, useUpdateInfection,
  type Infection, type InfectionInput,
} from "@/hooks/use-opportunistic-infections"

const errorText = (error: unknown) => error instanceof Error ? error.message : "Réessayez."
const date = (value: string | null | undefined) => value ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${value.slice(0, 10)}T12:00:00Z`)) : "—"
const todayIso = () => new Date().toISOString().slice(0, 10)
const select = "h-9 rounded-lg border bg-background px-2"
const evokedStage = (condition: string) => OI_CONDITIONS.find(([id]) => id === condition)?.[2] ?? null

/** Libellés des champs pour l'historique des corrections d'un épisode. */
const HISTORY_FIELDS: CorrectionField[] = [
  { name: "condition", label: "Affection", kind: "select", options: OI_CONDITION_OPTIONS }, { name: "otherName", label: "Nom (autre)", kind: "text" },
  { name: "certainty", label: "Certitude", kind: "select", options: OI_CERTAINTIES }, { name: "status", label: "Statut", kind: "select", options: OI_STATUSES },
  { name: "site", label: "Localisation", kind: "text" }, { name: "diagnosisMethod", label: "Méthode diagnostique", kind: "text" },
  { name: "onsetOn", label: "Début des symptômes", kind: "date" }, { name: "diagnosedOn", label: "Diagnostic", kind: "date" }, { name: "endedOn", label: "Fin", kind: "date" },
  { name: "treatment", label: "Traitement", kind: "textarea" }, { name: "treatmentStartedOn", label: "Début du traitement", kind: "date" }, { name: "treatmentEndedOn", label: "Fin du traitement", kind: "date" },
  { name: "notes", label: "Notes", kind: "textarea" },
]

/** Résumé pour la vue d'ensemble du dossier : affections en cours. */
export function InfectionsOverview({ patientId, onOpen }: { patientId: string; onOpen: () => void }) {
  const query = useInfections(patientId)
  if (!query.data) return null
  const active = query.data.infections.filter((item) => !item.retractedAt && item.status === "ACTIVE")
  return <Card><CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
    <div className="flex items-center gap-3"><span className="flex size-10 items-center justify-center rounded-xl bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300"><Bug className="size-5" /></span>
      <div><p className="font-semibold">Infections opportunistes</p>
        <p className="text-sm text-muted-foreground">{active.length ? active.map((item) => `${infectionName(item)}${item.certainty === "SUSPECTED" ? " (suspectée)" : ""}`).join(" · ") : "Aucune affection en cours enregistrée"}</p></div></div>
    <div className="flex items-center gap-2">{query.data.warnings.length > 0 && <Badge variant="outline" className="border-amber-300 text-amber-800 dark:text-amber-200"><AlertTriangle className="mr-1 size-3.5" />{query.data.warnings.length} point{query.data.warnings.length > 1 ? "s" : ""} à vérifier</Badge>}<Button size="sm" variant="outline" onClick={onOpen}>Ouvrir</Button></div>
  </CardContent></Card>
}

/** Onglet « Infections opportunistes » : épisodes, corrections avec motif, retrait des saisies erronées. Écriture réservée au médecin traitant. */
export function OpportunisticInfectionsPanel({ patientId, readOnly, revisionCount }: { patientId: string; readOnly: boolean; revisionCount: (id: string) => number }) {
  const query = useInfections(patientId)
  const [editing, setEditing] = useState<Infection | "new" | null>(null)
  if (query.isLoading) return <Skeleton className="h-64 w-full" />
  if (query.isError || !query.data) return <Card><CardContent className="p-6 text-sm text-destructive">{errorText(query.error)}</CardContent></Card>
  const { infections, warnings } = query.data
  const general = warnings.filter((warning) => !warning.infectionId)
  const groups: [string, Infection[]][] = [
    ["En cours", infections.filter((item) => !item.retractedAt && item.status === "ACTIVE")],
    ["Antécédents (résolues ou écartées)", infections.filter((item) => !item.retractedAt && item.status !== "ACTIVE")],
    ["Saisies retirées", infections.filter((item) => item.retractedAt)],
  ]

  return <div className="space-y-5">
    {general.length > 0 && <Warnings messages={general.map((warning) => warning.message)} />}
    <Card><CardHeader className="flex flex-row items-center justify-between gap-3"><CardTitle className="flex items-center gap-2"><Bug className="size-5" />Infections et affections opportunistes</CardTitle>
      {!readOnly && editing === null && <Button size="sm" onClick={() => setEditing("new")}><Plus className="mr-1.5 size-4" />Ajouter</Button>}
    </CardHeader><CardContent className="space-y-5">
      {editing === "new" && <InfectionForm patientId={patientId} current={null} onDone={() => setEditing(null)} />}
      {infections.length === 0 && editing !== "new" && <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Aucune infection opportuniste enregistrée. Cela ne signifie pas qu’aucune n’a été dépistée.</p>}
      {groups.map(([title, items]) => items.length > 0 && <section key={title} className="space-y-2">
        <h3 className="text-sm font-semibold text-muted-foreground">{title}</h3>
        {items.map((item) => editing !== "new" && editing?.id === item.id
          ? <InfectionForm key={item.id} patientId={patientId} current={item} onDone={() => setEditing(null)} />
          : <InfectionCard key={item.id} patientId={patientId} item={item} readOnly={readOnly} warnings={warnings.filter((warning) => warning.infectionId === item.id).map((warning) => warning.message)} revisionCount={revisionCount(item.id)} onEdit={editing === null ? () => setEditing(item) : undefined} />)}
      </section>)}
    </CardContent></Card>
  </div>
}

function Warnings({ messages }: { messages: string[] }) {
  return <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
    <p className="flex items-center gap-2 font-semibold"><AlertTriangle className="size-4" />Points à vérifier (n’empêchent pas l’enregistrement)</p>
    <ul className="list-disc space-y-1 pl-5">{messages.map((message) => <li key={message}>{message}</li>)}</ul>
  </div>
}

function InfectionCard({ patientId, item, readOnly, warnings, revisionCount, onEdit }: { patientId: string; item: Infection; readOnly: boolean; warnings: string[]; revisionCount: number; onEdit?: () => void }) {
  const retracted = Boolean(item.retractedAt)
  return <article className={`rounded-xl border p-4 text-sm ${retracted ? "opacity-60" : ""}`}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className={retracted ? "line-through" : ""}>
        <h4 className="font-semibold">{infectionName(item)}</h4>
        <p className="text-xs text-muted-foreground">Diagnostic le {date(item.diagnosedOn)}{item.onsetOn ? ` · symptômes depuis le ${date(item.onsetOn)}` : ""}{item.endedOn ? ` · ${item.status === "RULED_OUT" ? "écartée" : "résolue"} le ${date(item.endedOn)}` : ""} · saisi par {item.enteredBy}</p>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant={item.certainty === "CONFIRMED" ? "secondary" : "outline"}>{labelOf(OI_CERTAINTIES, item.certainty)}</Badge>
        <Badge variant={item.status === "ACTIVE" ? "destructive" : "outline"}>{labelOf(OI_STATUSES, item.status)}</Badge>
        {!retracted && <RevisionHistoryButton patientId={patientId} entryId={item.id} entryLabel={infectionName(item)} fields={HISTORY_FIELDS} count={revisionCount} />}
        {!retracted && !readOnly && onEdit && <Button size="sm" variant="ghost" onClick={onEdit}><Pencil className="mr-1.5 size-3.5" />Modifier</Button>}
        {!retracted && !readOnly && <RetractButton patientId={patientId} id={item.id} />}
      </div>
    </div>
    {!retracted && <dl className="mt-3 grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
      {item.site && <Detail label="Localisation" value={item.site} />}
      {item.diagnosisMethod && <Detail label="Méthode diagnostique" value={item.diagnosisMethod} />}
      {item.treatment && <Detail label="Traitement" value={item.treatment} />}
      {(item.treatmentStartedOn || item.treatmentEndedOn) && <Detail label="Période de traitement" value={`${date(item.treatmentStartedOn)} → ${item.treatmentEndedOn ? date(item.treatmentEndedOn) : "en cours"}`} />}
      {evokedStage(item.condition) && <Detail label="Classification OMS" value={`Évoque le stade clinique ${evokedStage(item.condition)}`} />}
      {item.notes && <div className="sm:col-span-2"><Detail label="Notes" value={item.notes} /></div>}
    </dl>}
    {retracted && <p className="mt-2 text-xs text-muted-foreground">Retiré par {item.retractedBy} : {item.retractionReason}</p>}
    {warnings.length > 0 && <ul className="mt-3 space-y-1 rounded-lg bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-100">{warnings.map((message) => <li key={message} className="flex gap-1.5"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" />{message}</li>)}</ul>}
  </article>
}

function Detail({ label, value }: { label: string; value: string }) {
  return <div><dt className="inline text-muted-foreground">{label} : </dt><dd className="inline whitespace-pre-wrap">{value}</dd></div>
}

function RetractButton({ patientId, id }: { patientId: string; id: string }) {
  const retract = useRetractInfection(patientId)
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState("")
  if (!open) return <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setOpen(true)}>Retirer</Button>
  return <form className="flex w-full gap-2" onSubmit={(event) => { event.preventDefault(); retract.mutateAsync({ id, reason: reason.trim() }).then((result) => { toast.success(result.message); setOpen(false) }, (error) => toast.error("Retrait impossible", { description: errorText(error) })) }}>
    <Input autoFocus required minLength={3} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Motif (ex. saisie en double, mauvais patient)" aria-label="Motif du retrait" />
    <Button size="sm" type="submit" disabled={retract.isPending || reason.trim().length < 3}>Confirmer</Button><Button size="sm" type="button" variant="ghost" onClick={() => setOpen(false)}>Annuler</Button>
  </form>
}

function InfectionForm({ patientId, current, onDone }: { patientId: string; current: Infection | null; onDone: () => void }) {
  const create = useCreateInfection(patientId)
  const update = useUpdateInfection(patientId)
  const pending = create.isPending || update.isPending
  const [form, setForm] = useState({
    condition: current?.condition ?? "TUBERCULOSIS_PULMONARY", otherName: current?.otherName ?? "", certainty: current?.certainty ?? "SUSPECTED", status: current?.status ?? "ACTIVE",
    site: current?.site ?? "", diagnosisMethod: current?.diagnosisMethod ?? "", onsetOn: current?.onsetOn ?? "", diagnosedOn: current?.diagnosedOn ?? todayIso(), endedOn: current?.endedOn ?? "",
    treatment: current?.treatment ?? "", treatmentStartedOn: current?.treatmentStartedOn ?? "", treatmentEndedOn: current?.treatmentEndedOn ?? "", notes: current?.notes ?? "", reason: "",
  })
  const set = (key: keyof typeof form, value: string) => setForm((state) => ({ ...state, [key]: value }))
  const closed = form.status !== "ACTIVE"
  const text = (value: string) => value.trim() || null

  async function submit(event: FormEvent) {
    event.preventDefault()
    const body: InfectionInput = {
      condition: form.condition, otherName: form.condition === "OTHER" ? text(form.otherName) : null, certainty: form.certainty, status: form.status,
      site: text(form.site), diagnosisMethod: text(form.diagnosisMethod), onsetOn: form.onsetOn || null, diagnosedOn: form.diagnosedOn, endedOn: closed ? form.endedOn || null : null,
      treatment: text(form.treatment), treatmentStartedOn: form.treatmentStartedOn || null, treatmentEndedOn: form.treatmentEndedOn || null, notes: text(form.notes),
    }
    try {
      const result = current ? await update.mutateAsync({ ...body, id: current.id, reason: form.reason.trim() }) : await create.mutateAsync(body)
      toast.success(result.message); onDone()
    } catch (error) { toast.error("Enregistrement impossible", { description: errorText(error) }) }
  }

  const stage = evokedStage(form.condition)
  return <form className="grid gap-3 rounded-xl border p-4 md:grid-cols-3" onSubmit={(event) => void submit(event)}>
    <label className="grid gap-1.5 text-sm md:col-span-2"><span className="font-medium">Affection *</span><select className={select} value={form.condition} onChange={(event) => set("condition", event.target.value)}>{OI_CONDITION_OPTIONS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      {stage && <span className="text-xs text-muted-foreground">Évoque le stade clinique OMS {stage} : le stade reste à évaluer par vous dans l’onglet « Diagnostic VIH ».</span>}</label>
    {form.condition === "OTHER" ? <label className="grid gap-1.5 text-sm"><span className="font-medium">Nom de l’affection *</span><Input required maxLength={255} value={form.otherName} onChange={(event) => set("otherName", event.target.value)} /></label> : <div className="hidden md:block" />}
    <label className="grid gap-1.5 text-sm"><span className="font-medium">Certitude *</span><select className={select} value={form.certainty} onChange={(event) => set("certainty", event.target.value)}>{OI_CERTAINTIES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
    <label className="grid gap-1.5 text-sm"><span className="font-medium">Statut *</span><select className={select} value={form.status} onChange={(event) => set("status", event.target.value)}>{OI_STATUSES.filter(([id]) => id !== "RULED_OUT" || form.certainty === "SUSPECTED").map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
    {closed ? <label className="grid gap-1.5 text-sm"><span className="font-medium">{form.status === "RULED_OUT" ? "Écartée le *" : "Résolue le *"}</span><Input type="date" required min={form.diagnosedOn || undefined} max={todayIso()} value={form.endedOn} onChange={(event) => set("endedOn", event.target.value)} /></label> : <div className="hidden md:block" />}
    <label className="grid gap-1.5 text-sm"><span className="font-medium">Début des symptômes</span><Input type="date" max={form.diagnosedOn || todayIso()} value={form.onsetOn} onChange={(event) => set("onsetOn", event.target.value)} /></label>
    <label className="grid gap-1.5 text-sm"><span className="font-medium">Date du diagnostic *</span><Input type="date" required max={todayIso()} value={form.diagnosedOn} onChange={(event) => set("diagnosedOn", event.target.value)} /></label>
    <label className="grid gap-1.5 text-sm"><span className="font-medium">Localisation</span><Input maxLength={255} placeholder="Ex. ganglionnaire, méningée" value={form.site} onChange={(event) => set("site", event.target.value)} /></label>
    <label className="grid gap-1.5 text-sm md:col-span-3"><span className="font-medium">Méthode diagnostique</span><Input maxLength={500} placeholder="Ex. GeneXpert sur crachat, antigène cryptococcique, clinique" value={form.diagnosisMethod} onChange={(event) => set("diagnosisMethod", event.target.value)} /></label>
    <label className="grid gap-1.5 text-sm md:col-span-3"><span className="font-medium">Traitement</span><textarea className="min-h-14 rounded-lg border bg-background px-3 py-2" maxLength={2000} placeholder="Texte libre ; les ordonnances restent gérées dans l’onglet « Ordonnances »." value={form.treatment} onChange={(event) => set("treatment", event.target.value)} /></label>
    <label className="grid gap-1.5 text-sm"><span className="font-medium">Début du traitement</span><Input type="date" max={todayIso()} value={form.treatmentStartedOn} onChange={(event) => set("treatmentStartedOn", event.target.value)} /></label>
    <label className="grid gap-1.5 text-sm"><span className="font-medium">Fin du traitement</span><Input type="date" disabled={!form.treatmentStartedOn} min={form.treatmentStartedOn || undefined} max={todayIso()} value={form.treatmentEndedOn} onChange={(event) => set("treatmentEndedOn", event.target.value)} /></label>
    <div className="hidden md:block" />
    <label className="grid gap-1.5 text-sm md:col-span-3"><span className="font-medium">Notes</span><textarea className="min-h-14 rounded-lg border bg-background px-3 py-2" maxLength={4000} value={form.notes} onChange={(event) => set("notes", event.target.value)} /></label>
    {current && <label className="grid gap-1.5 text-sm md:col-span-3"><span className="font-medium">Motif de la modification *</span><Input required minLength={3} value={form.reason} onChange={(event) => set("reason", event.target.value)} placeholder="Ex. confirmation par GeneXpert, fin du traitement" /></label>}
    <div className="flex gap-2 md:col-span-3"><Button type="submit" disabled={pending || (current !== null && form.reason.trim().length < 3)}>{pending && <Loader2 className="mr-2 size-4 animate-spin" />}Enregistrer</Button><Button type="button" variant="outline" onClick={onDone}>Annuler</Button></div>
  </form>
}
