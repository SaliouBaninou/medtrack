import { useState, type FormEvent } from "react"
import { Brain, Loader2, Lock, Plus } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { useAvailablePsychologists, useCreatePsychNote, usePatientPsychologist, usePsychNotes, useSetPatientPsychologist } from "@/hooks/use-psychologists"

const errorText = (error: unknown) => error instanceof Error ? error.message : "Réessayez."
const PSYCH_NOTE_TYPES: [string, string][] = [["SESSION", "Séance"], ["EVALUATION", "Évaluation"], ["FOLLOW_UP", "Suivi"], ["CRISIS", "Situation de crise"], ["OTHER", "Autre"]]
const RISK_LEVELS: [string, string][] = [["NONE", "Aucun"], ["LOW", "Faible"], ["MODERATE", "Modéré"], ["HIGH", "Élevé"]]
const label = (options: [string, string][], value: string | null) => options.find(([id]) => id === value)?.[1] ?? value ?? "—"
const pad = (value: number) => String(value).padStart(2, "0")
const nowLocal = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}` }

/** Médecin traitant : relier le patient à un psychologue actif de l'établissement, ou retirer le lien. */
export function PsychologistLinkCard({ patientId }: { patientId: string }) {
  const current = usePatientPsychologist(patientId)
  const [choosing, setChoosing] = useState(false)
  const available = useAvailablePsychologists(choosing)
  const setLink = useSetPatientPsychologist(patientId)
  const [selected, setSelected] = useState("")
  const linked = current.data?.psychologist ?? null

  const save = (psychologistId: string | null) => setLink.mutateAsync(psychologistId).then((result) => { toast.success(result.message); setChoosing(false) }, (error) => toast.error("Modification impossible", { description: errorText(error) }))

  return <Card><CardHeader><CardTitle className="flex items-center gap-2"><Brain className="size-5" />Psychologue</CardTitle></CardHeader><CardContent className="space-y-3 text-sm">
    <p className="text-muted-foreground">Le psychologue relié consulte ce dossier en lecture seule et tient le suivi psychologique, que seuls vous et lui pouvez lire.</p>
    {current.isLoading ? <Skeleton className="h-10 w-full" /> : current.isError ? <p className="text-destructive">Impossible de charger le psychologue.</p> : linked
      ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"><div><p className="font-medium">{linked.name}</p><p className="text-xs text-muted-foreground">{linked.title}{linked.status !== "active" ? " · compte inactif" : ""}</p></div><div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => setChoosing(true)}>Changer</Button><Button size="sm" variant="ghost" disabled={setLink.isPending} onClick={() => { if (window.confirm(`Retirer ${linked.name} du suivi de ce patient ? Il n'aura plus accès au dossier ; les notes sont conservées.`)) void save(null) }}>Retirer</Button></div></div>
      : !choosing && <div className="flex items-center justify-between gap-2 rounded-lg border border-dashed p-3"><span className="text-muted-foreground">Aucun psychologue relié.</span><Button size="sm" onClick={() => setChoosing(true)}><Plus className="mr-1.5 size-4" />Relier</Button></div>}
    {choosing && <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(event) => { event.preventDefault(); if (selected) void save(selected) }}>
      {available.isLoading ? <Skeleton className="h-9 flex-1" /> : <select aria-label="Psychologue" className="h-9 flex-1 rounded-lg border bg-background px-2" value={selected} onChange={(event) => setSelected(event.target.value)} required>
        <option value="">{available.data?.psychologists.length ? "Choisir un psychologue…" : "Aucun psychologue actif dans l’établissement"}</option>
        {available.data?.psychologists.filter((item) => item.id !== linked?.id).map((item) => <option key={item.id} value={item.id}>{item.name} · {item.title}</option>)}
      </select>}
      <Button type="submit" disabled={!selected || setLink.isPending}>{setLink.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}Relier</Button>
      <Button type="button" variant="outline" onClick={() => setChoosing(false)}>Annuler</Button>
    </form>}
  </CardContent></Card>
}

/** Suivi psychologique : rédigé par le psychologue relié ; le médecin traitant le lit sans pouvoir écrire (l'API refuse tout autre accès). */
export function PsychNotesPanel({ patientId, canWrite }: { patientId: string; canWrite: boolean }) {
  const notes = usePsychNotes(patientId)
  const create = useCreatePsychNote(patientId)
  const empty = { sessionAt: nowLocal(), type: "SESSION", content: "", plan: "", riskLevel: "", nextSessionOn: "" }
  const [form, setForm] = useState(empty)
  const set = (key: keyof typeof empty, value: string) => setForm((current) => ({ ...current, [key]: value }))

  async function submit(event: FormEvent) {
    event.preventDefault()
    try {
      await create.mutateAsync({ sessionAt: new Date(form.sessionAt).toISOString(), type: form.type, content: form.content.trim(), ...(form.plan.trim() ? { plan: form.plan.trim() } : {}), ...(form.riskLevel ? { riskLevel: form.riskLevel } : {}), ...(form.nextSessionOn ? { nextSessionOn: form.nextSessionOn } : {}) })
      toast.success("Note enregistrée")
      setForm({ ...empty, sessionAt: nowLocal() })
    } catch (error) { toast.error("Enregistrement impossible", { description: errorText(error) }) }
  }

  return <Card><CardHeader><CardTitle className="flex items-center gap-2"><Brain className="size-5" />Suivi psychologique</CardTitle></CardHeader><CardContent className="space-y-5">
    <p className="flex items-start gap-2 rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground"><Lock className="mt-0.5 size-3.5 shrink-0" />Accès restreint : rédigé par le psychologue relié, consultable par le médecin traitant. Ces notes ne sont visibles ni du patient, ni des stagiaires, ni de l’administration. Chaque consultation est tracée.</p>
    {canWrite ? <form className="grid gap-3 md:grid-cols-2" onSubmit={(event) => void submit(event)}>
      <label className="grid gap-1.5 text-sm"><span className="font-medium">Date et heure *</span><Input type="datetime-local" required value={form.sessionAt} onChange={(event) => set("sessionAt", event.target.value)} /></label>
      <label className="grid gap-1.5 text-sm"><span className="font-medium">Type *</span><select className="h-9 rounded-lg border bg-background px-2" value={form.type} onChange={(event) => set("type", event.target.value)}>{PSYCH_NOTE_TYPES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
      <label className="grid gap-1.5 text-sm md:col-span-2"><span className="font-medium">Observations *</span><textarea className="min-h-28 rounded-lg border bg-background px-3 py-2" required minLength={2} value={form.content} onChange={(event) => set("content", event.target.value)} /></label>
      <label className="grid gap-1.5 text-sm md:col-span-2"><span className="font-medium">Plan d’accompagnement</span><textarea className="min-h-16 rounded-lg border bg-background px-3 py-2" value={form.plan} onChange={(event) => set("plan", event.target.value)} /></label>
      <label className="grid gap-1.5 text-sm"><span className="font-medium">Niveau de risque évalué</span><select className="h-9 rounded-lg border bg-background px-2" value={form.riskLevel} onChange={(event) => set("riskLevel", event.target.value)}><option value="">Non évalué</option>{RISK_LEVELS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
      <label className="grid gap-1.5 text-sm"><span className="font-medium">Prochaine séance</span><Input type="date" value={form.nextSessionOn} onChange={(event) => set("nextSessionOn", event.target.value)} /></label>
      <div className="md:col-span-2"><Button type="submit" disabled={create.isPending || form.content.trim().length < 2}>{create.isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Plus className="mr-2 size-4" />}Ajouter la note</Button></div>
    </form> : <p className="text-sm text-muted-foreground">Lecture seule : seul le psychologue relié au patient rédige ce suivi. Si aucun psychologue n’est relié, reliez-en un depuis la vue d’ensemble.</p>}
    {notes.isLoading ? <Skeleton className="h-24 w-full" /> : notes.isError ? <p className="text-sm text-destructive">{errorText(notes.error)}</p> : notes.data?.notes.length
      ? <div className="space-y-3">{notes.data.notes.map((note) => <article key={note.id} className="rounded-xl border p-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{label(PSYCH_NOTE_TYPES, note.type)} · {new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(note.sessionAt))}</h3>{note.riskLevel && <Badge variant={note.riskLevel === "HIGH" ? "destructive" : "outline"}>Risque : {label(RISK_LEVELS, note.riskLevel)}</Badge>}</div>
        <p className="text-xs text-muted-foreground">{note.authorName} · {note.authorRole === "DOCTOR" ? "médecin traitant" : "psychologue"}</p>
        <p className="mt-2 whitespace-pre-wrap">{note.content}</p>
        {note.plan && <p className="mt-2 whitespace-pre-wrap"><strong>Plan :</strong> {note.plan}</p>}
        {note.nextSessionOn && <p className="mt-1 text-muted-foreground">Prochaine séance : {new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(note.nextSessionOn))}</p>}
      </article>)}</div>
      : <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Aucune note de suivi psychologique.</p>}
  </CardContent></Card>
}
