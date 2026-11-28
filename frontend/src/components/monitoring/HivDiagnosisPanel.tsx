import { useState, type FormEvent } from "react"
import { AlertTriangle, Dna, Loader2, Pencil, Plus } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { RevisionHistoryButton, type CorrectionField } from "@/components/medical-record/EntryCorrection"
import {
  HIV_TEST_RESULTS, HIV_TEST_TYPES, HIV_TYPES, TRANSMISSION_MODES, labelOf, useAddHivStage, useAddHivTest, useHivDiagnosis, useRetractHivItem, useSaveHivDiagnosis,
  type DiagnosisInput, type HivDiagnosis, type HivDiagnosisResponse,
} from "@/hooks/use-hiv-diagnosis"

const errorText = (error: unknown) => error instanceof Error ? error.message : "Réessayez."
const date = (value: string | null | undefined) => value ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${value.slice(0, 10)}T12:00:00Z`)) : "—"
const todayIso = () => new Date().toISOString().slice(0, 10)
const select = "h-9 rounded-lg border bg-background px-2"
/** Libellés des champs pour l'historique des modifications de la fiche. */
const HISTORY_FIELDS: CorrectionField[] = [
  { name: "status", label: "Statut", kind: "select", options: [["PRESUMPTIVE", "Présumé"], ["CONFIRMED", "Confirmé"]] },
  { name: "hivType", label: "Type", kind: "select", options: HIV_TYPES },
  { name: "diagnosedOn", label: "Premier test positif", kind: "date" }, { name: "confirmedOn", label: "Confirmation", kind: "date" },
  { name: "careEntryOn", label: "Entrée dans les soins", kind: "date" },
  { name: "transmissionMode", label: "Mode de transmission", kind: "select", options: TRANSMISSION_MODES }, { name: "notes", label: "Notes", kind: "textarea" },
]

/** Résumé pour la vue d'ensemble du dossier. */
export function HivDiagnosisOverview({ patientId, onOpen }: { patientId: string; onOpen: () => void }) {
  const query = useHivDiagnosis(patientId)
  const data = query.data
  if (!data) return null
  return <Card><CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
    <div className="flex items-center gap-3"><span className="flex size-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300"><Dna className="size-5" /></span>
      <div><p className="font-semibold">Diagnostic VIH</p>
        <p className="text-sm text-muted-foreground">{data.diagnosis ? `${data.diagnosis.status === "CONFIRMED" ? `Confirmé le ${date(data.diagnosis.confirmedOn)}` : "Présumé"} · ${labelOf(HIV_TYPES, data.diagnosis.hivType)}${data.stage.current ? ` · stade OMS ${data.stage.current.stage}` : ""}` : "Non renseigné"}</p></div></div>
    <div className="flex items-center gap-2">{data.warnings.length > 0 && <Badge variant="outline" className="border-amber-300 text-amber-800 dark:text-amber-200"><AlertTriangle className="mr-1 size-3.5" />{data.warnings.length} point{data.warnings.length > 1 ? "s" : ""} à vérifier</Badge>}<Button size="sm" variant="outline" onClick={onOpen}>Ouvrir</Button></div>
  </CardContent></Card>
}

/** Onglet « Diagnostic VIH » : fiche, tests diagnostiques et stades cliniques OMS. Écriture réservée au médecin traitant. */
export function HivDiagnosisPanel({ patientId, readOnly, revisionCount }: { patientId: string; readOnly: boolean; revisionCount: (id: string) => number }) {
  const query = useHivDiagnosis(patientId)
  const [editing, setEditing] = useState(false)
  if (query.isLoading) return <Skeleton className="h-64 w-full" />
  if (query.isError || !query.data) return <Card><CardContent className="p-6 text-sm text-destructive">{errorText(query.error)}</CardContent></Card>
  const data = query.data
  const diagnosis = data.diagnosis

  return <div className="space-y-5">
    {data.warnings.length > 0 && <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
      <p className="flex items-center gap-2 font-semibold"><AlertTriangle className="size-4" />Points à vérifier (n’empêchent pas l’enregistrement)</p>
      <ul className="list-disc space-y-1 pl-5">{data.warnings.map((warning) => <li key={warning.code}>{warning.message}</li>)}</ul>
    </div>}

    <Card><CardHeader className="flex flex-row items-center justify-between gap-3"><CardTitle className="flex items-center gap-2"><Dna className="size-5" />Fiche diagnostic</CardTitle>
      <div className="flex items-center gap-1">{diagnosis && <RevisionHistoryButton patientId={patientId} entryId={diagnosis.id} entryLabel="Diagnostic VIH" fields={HISTORY_FIELDS} count={revisionCount(diagnosis.id)} />}{!readOnly && !editing && <Button size="sm" variant={diagnosis ? "ghost" : "default"} onClick={() => setEditing(true)}>{diagnosis ? <><Pencil className="mr-1.5 size-4" />Modifier</> : <><Plus className="mr-1.5 size-4" />Renseigner</>}</Button>}</div>
    </CardHeader><CardContent>
      {editing ? <DiagnosisForm patientId={patientId} current={diagnosis} onDone={() => setEditing(false)} />
        : diagnosis ? <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <Item label="Statut" value={<Badge variant={diagnosis.status === "CONFIRMED" ? "secondary" : "outline"}>{diagnosis.status === "CONFIRMED" ? "Confirmé" : "Présumé"}</Badge>} />
          <Item label="Type" value={labelOf(HIV_TYPES, diagnosis.hivType)} />
          <Item label="Premier test positif" value={date(diagnosis.diagnosedOn)} />
          <Item label="Confirmation" value={date(diagnosis.confirmedOn)} />
          <Item label="Entrée dans les soins" value={date(diagnosis.careEntryOn)} />
          <Item label="Mode de transmission" value={diagnosis.transmissionMode ? labelOf(TRANSMISSION_MODES, diagnosis.transmissionMode) : "Non renseigné"} />
          <Item label="Stade OMS actuel" value={data.stage.current ? `Stade ${data.stage.current.stage} (${date(data.stage.current.assessedOn)})` : "Non évalué"} />
          <Item label="Stade le plus avancé" value={data.stage.highest ? `Stade ${data.stage.highest}` : "—"} />
          {diagnosis.notes && <div className="sm:col-span-2 lg:col-span-3"><dt className="text-muted-foreground">Notes</dt><dd className="mt-1 whitespace-pre-wrap">{diagnosis.notes}</dd></div>}
        </dl> : <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Le diagnostic VIH n’est pas encore renseigné pour ce patient.</p>}
    </CardContent></Card>

    <div className="grid gap-5 xl:grid-cols-2">
      <TestsCard patientId={patientId} data={data} readOnly={readOnly} />
      <StagesCard patientId={patientId} data={data} readOnly={readOnly} />
    </div>
  </div>
}

function Item({ label, value }: { label: string; value: React.ReactNode }) {
  return <div><dt className="text-muted-foreground">{label}</dt><dd className="mt-1 font-medium">{value}</dd></div>
}

function DiagnosisForm({ patientId, current, onDone }: { patientId: string; current: HivDiagnosis | null; onDone: () => void }) {
  const save = useSaveHivDiagnosis(patientId)
  const [form, setForm] = useState({
    status: current?.status ?? "PRESUMPTIVE", hivType: current?.hivType ?? "UNDETERMINED", diagnosedOn: current?.diagnosedOn ?? "",
    confirmedOn: current?.confirmedOn ?? "", careEntryOn: current?.careEntryOn ?? "", transmissionMode: current?.transmissionMode ?? "", notes: current?.notes ?? "", reason: "",
  })
  const set = (key: keyof typeof form, value: string) => setForm((state) => ({ ...state, [key]: value }))

  async function submit(event: FormEvent) {
    event.preventDefault()
    const body: DiagnosisInput = {
      status: form.status as DiagnosisInput["status"], hivType: form.hivType, diagnosedOn: form.diagnosedOn,
      confirmedOn: form.confirmedOn || null, careEntryOn: form.careEntryOn || null, transmissionMode: form.transmissionMode || null, notes: form.notes.trim() || null,
      ...(current ? { reason: form.reason.trim() } : {}),
    }
    try { const result = await save.mutateAsync(body); toast.success(result.message); onDone() }
    catch (error) { toast.error("Enregistrement impossible", { description: errorText(error) }) }
  }

  return <form className="grid gap-3 md:grid-cols-3" onSubmit={(event) => void submit(event)}>
    <label className="grid gap-1.5 text-sm"><span className="font-medium">Statut *</span><select className={select} value={form.status} onChange={(event) => set("status", event.target.value)}><option value="PRESUMPTIVE">Présumé</option><option value="CONFIRMED">Confirmé</option></select></label>
    <label className="grid gap-1.5 text-sm"><span className="font-medium">Type *</span><select className={select} value={form.hivType} onChange={(event) => set("hivType", event.target.value)}>{HIV_TYPES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
    <label className="grid gap-1.5 text-sm"><span className="font-medium">Mode de transmission</span><select className={select} value={form.transmissionMode} onChange={(event) => set("transmissionMode", event.target.value)}><option value="">Non renseigné</option>{TRANSMISSION_MODES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
    <label className="grid gap-1.5 text-sm"><span className="font-medium">Premier test positif *</span><Input type="date" required max={todayIso()} value={form.diagnosedOn} onChange={(event) => set("diagnosedOn", event.target.value)} /></label>
    <label className="grid gap-1.5 text-sm"><span className="font-medium">Confirmation{form.status === "CONFIRMED" && " *"}</span><Input type="date" required={form.status === "CONFIRMED"} max={todayIso()} min={form.diagnosedOn || undefined} value={form.confirmedOn} onChange={(event) => set("confirmedOn", event.target.value)} /></label>
    <label className="grid gap-1.5 text-sm"><span className="font-medium">Entrée dans les soins</span><Input type="date" max={todayIso()} value={form.careEntryOn} onChange={(event) => set("careEntryOn", event.target.value)} /></label>
    <label className="grid gap-1.5 text-sm md:col-span-3"><span className="font-medium">Notes</span><textarea className="min-h-16 rounded-lg border bg-background px-3 py-2" maxLength={4000} value={form.notes} onChange={(event) => set("notes", event.target.value)} /></label>
    {current && <label className="grid gap-1.5 text-sm md:col-span-3"><span className="font-medium">Motif de la modification *</span><Input required minLength={3} value={form.reason} onChange={(event) => set("reason", event.target.value)} placeholder="Ex. confirmation par le laboratoire de référence" /></label>}
    <p className="text-xs text-muted-foreground md:col-span-3">La confirmation relève de votre décision selon l’algorithme national de dépistage ; MedTrack ne l’établit pas à votre place.</p>
    <div className="flex gap-2 md:col-span-3"><Button type="submit" disabled={save.isPending}>{save.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}Enregistrer</Button><Button type="button" variant="outline" onClick={onDone}>Annuler</Button></div>
  </form>
}

function RetractButton({ patientId, kind, id }: { patientId: string; kind: "tests" | "stages"; id: string }) {
  const retract = useRetractHivItem(patientId)
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState("")
  if (!open) return <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setOpen(true)}>Retirer</Button>
  return <form className="mt-2 flex w-full gap-2" onSubmit={(event) => { event.preventDefault(); retract.mutateAsync({ kind, id, reason: reason.trim() }).then((result) => { toast.success(result.message); setOpen(false) }, (error) => toast.error("Retrait impossible", { description: errorText(error) })) }}>
    <Input autoFocus required minLength={3} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Motif (ex. saisie en double)" aria-label="Motif du retrait" />
    <Button size="sm" type="submit" disabled={retract.isPending || reason.trim().length < 3}>Confirmer</Button><Button size="sm" type="button" variant="ghost" onClick={() => setOpen(false)}>Annuler</Button>
  </form>
}

function TestsCard({ patientId, data, readOnly }: { patientId: string; data: HivDiagnosisResponse; readOnly: boolean }) {
  const add = useAddHivTest(patientId)
  const empty = { testType: "RAPID_TEST", testName: "", result: "POSITIVE", performedOn: todayIso(), laboratory: "" }
  const [form, setForm] = useState(empty)
  const [open, setOpen] = useState(false)
  const set = (key: keyof typeof empty, value: string) => setForm((state) => ({ ...state, [key]: value }))
  return <Card><CardHeader className="flex flex-row items-center justify-between"><CardTitle className="text-base">Tests diagnostiques</CardTitle>{!readOnly && !open && <Button size="sm" variant="outline" onClick={() => setOpen(true)}><Plus className="mr-1.5 size-4" />Ajouter</Button>}</CardHeader><CardContent className="space-y-3">
    {open && <form className="grid gap-2 rounded-lg border p-3 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); add.mutateAsync({ testType: form.testType, result: form.result, performedOn: form.performedOn, ...(form.testName.trim() ? { testName: form.testName.trim() } : {}), ...(form.laboratory.trim() ? { laboratory: form.laboratory.trim() } : {}) }).then((result) => { toast.success(result.message); setForm(empty); setOpen(false) }, (error) => toast.error("Enregistrement impossible", { description: errorText(error) })) }}>
      <select aria-label="Type de test" className={select} value={form.testType} onChange={(event) => set("testType", event.target.value)}>{HIV_TEST_TYPES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      <select aria-label="Résultat" className={select} value={form.result} onChange={(event) => set("result", event.target.value)}>{HIV_TEST_RESULTS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      <Input type="date" aria-label="Date du test" required max={todayIso()} value={form.performedOn} onChange={(event) => set("performedOn", event.target.value)} />
      <Input aria-label="Nom du test" placeholder="Nom commercial (facultatif)" maxLength={255} value={form.testName} onChange={(event) => set("testName", event.target.value)} />
      <Input className="sm:col-span-2" aria-label="Laboratoire" placeholder="Laboratoire (facultatif)" maxLength={255} value={form.laboratory} onChange={(event) => set("laboratory", event.target.value)} />
      <div className="flex gap-2 sm:col-span-2"><Button size="sm" type="submit" disabled={add.isPending}>Enregistrer</Button><Button size="sm" type="button" variant="ghost" onClick={() => setOpen(false)}>Annuler</Button></div>
    </form>}
    {data.tests.length ? <ul className="space-y-2">{data.tests.map((test) => <li key={test.id} className={`flex flex-wrap items-start justify-between gap-2 rounded-lg border p-3 text-sm ${test.retractedAt ? "opacity-60" : ""}`}>
      <div className={test.retractedAt ? "line-through" : ""}><p className="font-medium">{labelOf(HIV_TEST_TYPES, test.testType)}{test.testName ? ` · ${test.testName}` : ""} — <span className={test.result === "POSITIVE" ? "text-rose-700 dark:text-rose-300" : ""}>{labelOf(HIV_TEST_RESULTS, test.result)}</span></p><p className="text-xs text-muted-foreground">{date(test.performedOn)}{test.laboratory ? ` · ${test.laboratory}` : ""} · saisi par {test.enteredBy}</p></div>
      {test.retractedAt ? <p className="w-full text-xs text-muted-foreground no-underline">Retiré par {test.retractedBy} : {test.retractionReason}</p> : !readOnly && <RetractButton patientId={patientId} kind="tests" id={test.id} />}
    </li>)}</ul> : <p className="text-sm text-muted-foreground">Aucun test enregistré.</p>}
  </CardContent></Card>
}

function StagesCard({ patientId, data, readOnly }: { patientId: string; data: HivDiagnosisResponse; readOnly: boolean }) {
  const add = useAddHivStage(patientId)
  const [form, setForm] = useState({ stage: "1", assessedOn: todayIso(), notes: "" })
  const [open, setOpen] = useState(false)
  return <Card><CardHeader className="flex flex-row items-center justify-between"><CardTitle className="text-base">Stade clinique OMS</CardTitle>{!readOnly && !open && <Button size="sm" variant="outline" onClick={() => setOpen(true)}><Plus className="mr-1.5 size-4" />Évaluer</Button>}</CardHeader><CardContent className="space-y-3">
    {open && <form className="grid gap-2 rounded-lg border p-3 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); add.mutateAsync({ stage: Number(form.stage), assessedOn: form.assessedOn, ...(form.notes.trim() ? { notes: form.notes.trim() } : {}) }).then((result) => { toast.success(result.message); setForm({ stage: "1", assessedOn: todayIso(), notes: "" }); setOpen(false) }, (error) => toast.error("Enregistrement impossible", { description: errorText(error) })) }}>
      <select aria-label="Stade" className={select} value={form.stage} onChange={(event) => setForm({ ...form, stage: event.target.value })}>{[1, 2, 3, 4].map((stage) => <option key={stage} value={stage}>Stade {stage}</option>)}</select>
      <Input type="date" aria-label="Date d’évaluation" required max={todayIso()} value={form.assessedOn} onChange={(event) => setForm({ ...form, assessedOn: event.target.value })} />
      <Input className="sm:col-span-2" aria-label="Critères retenus" placeholder="Critères cliniques retenus (facultatif)" maxLength={2000} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
      <div className="flex gap-2 sm:col-span-2"><Button size="sm" type="submit" disabled={add.isPending}>Enregistrer</Button><Button size="sm" type="button" variant="ghost" onClick={() => setOpen(false)}>Annuler</Button></div>
    </form>}
    {data.stages.length ? <ul className="space-y-2">{data.stages.map((stage) => <li key={stage.id} className={`flex flex-wrap items-start justify-between gap-2 rounded-lg border p-3 text-sm ${stage.retractedAt ? "opacity-60" : ""}`}>
      <div className={stage.retractedAt ? "line-through" : ""}><p className="font-medium">Stade {stage.stage}</p><p className="text-xs text-muted-foreground">{date(stage.assessedOn)} · {stage.enteredBy}{stage.notes ? ` · ${stage.notes}` : ""}</p></div>
      {stage.retractedAt ? <p className="w-full text-xs text-muted-foreground">Retiré par {stage.retractedBy} : {stage.retractionReason}</p> : !readOnly && <RetractButton patientId={patientId} kind="stages" id={stage.id} />}
    </li>)}</ul> : <p className="text-sm text-muted-foreground">Aucune évaluation du stade OMS.</p>}
  </CardContent></Card>
}
