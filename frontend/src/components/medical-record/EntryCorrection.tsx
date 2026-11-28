import { useState, type FormEvent } from "react"
import { useQuery } from "@tanstack/react-query"
import { History, Loader2, Pencil } from "lucide-react"
import { toast } from "sonner"
import { api } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

/** Champ corrigeable d'une entrée du dossier. `bodyName` : nom attendu par l'API s'il diffère (motif de consultation). */
export type CorrectionField = {
  name: string
  label: string
  kind: "text" | "textarea" | "date" | "datetime" | "select"
  options?: [string, string][]
  required?: boolean
  bodyName?: string
}

type Values = Record<string, string>
type Revision = { id: string; createdAt: string; actorName: string; reason: string; changedFields: string[]; previousValues: Record<string, unknown>; newValues: Record<string, unknown> }

const pad = (value: number) => String(value).padStart(2, "0")
/** Valeur d'un champ pour le formulaire : date au format AAAA-MM-JJ, date-heure locale AAAA-MM-JJTHH:MM. */
const toInput = (value: unknown, kind: CorrectionField["kind"]) => {
  if (value === null || value === undefined) return ""
  if (kind === "date") return String(value).slice(0, 10)
  if (kind === "datetime") {
    const date = new Date(String(value))
    if (Number.isNaN(date.getTime())) return ""
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
  }
  return String(value)
}

const display = (value: unknown, field?: CorrectionField) => {
  if (value === null || value === undefined || value === "") return "vide"
  const text = String(value)
  const option = field?.options?.find(([id]) => id === text)
  if (option) return option[1]
  if (field?.kind === "datetime") return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(text))
  if (field?.kind === "date") return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(text))
  return text
}

/**
 * Boutons d'une entrée du dossier : « Corriger » (médecin) et « Corrigé N fois » (historique, médecin et stagiaire).
 * `quickActions` ouvrent la correction déjà préremplie (ex. confirmer une allergie) : le motif reste obligatoire.
 */
export function EntryActions({ patientId, path, entryId, entryLabel, fields, entry, revisionCount = 0, readOnly, onSaved, quickActions = [] }: {
  patientId: string
  path: string
  entryId: string
  entryLabel: string
  fields: CorrectionField[]
  entry: Record<string, unknown>
  revisionCount?: number
  readOnly: boolean
  onSaved: () => Promise<void> | void
  quickActions?: { label: string; changes: Values; hidden?: boolean }[]
}) {
  const initial = (): Values => Object.fromEntries(fields.map((field) => [field.name, toInput(entry[field.name], field.kind)]))
  const [open, setOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [values, setValues] = useState<Values>(initial)
  const [reason, setReason] = useState("")
  const [saving, setSaving] = useState(false)

  const start = (changes: Values = {}) => { setValues({ ...initial(), ...changes }); setReason(""); setOpen(true) }
  const base = initial()
  const changed = fields.filter((field) => values[field.name] !== base[field.name])

  async function submit(event: FormEvent) {
    event.preventDefault()
    const body: Record<string, unknown> = { reason: reason.trim() }
    for (const field of changed) {
      const raw = values[field.name].trim()
      body[field.bodyName ?? field.name] = raw === "" ? null : field.kind === "datetime" ? new Date(raw).toISOString() : raw
    }
    setSaving(true)
    try {
      await api.patch(`/patients/${patientId}/${path}/${entryId}`, body)
      await onSaved()
      toast.success("Correction enregistrée", { description: "L’ancienne version est conservée dans l’historique." })
      setOpen(false)
    } catch (error) {
      toast.error("Correction impossible", { description: error instanceof Error ? error.message : "Réessayez." })
    } finally { setSaving(false) }
  }

  return <div className="mt-3 flex flex-wrap items-center gap-2">
    {!readOnly && quickActions.filter((action) => !action.hidden).map((action) => <Button key={action.label} type="button" size="sm" variant="outline" onClick={() => start(action.changes)}>{action.label}</Button>)}
    {!readOnly && <Button type="button" size="sm" variant="ghost" onClick={() => start()}><Pencil className="mr-1.5 size-3.5" />Corriger</Button>}
    {revisionCount > 0 && <Button type="button" size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setHistoryOpen(true)}><History className="mr-1.5 size-3.5" />Corrigé {revisionCount} fois</Button>}

    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Corriger : {entryLabel}</DialogTitle><DialogDescription>Seuls les champs modifiés sont enregistrés. L’ancienne version, le motif et votre nom sont conservés.</DialogDescription></DialogHeader>
        <form className="grid gap-3 md:grid-cols-2" onSubmit={(event) => void submit(event)}>
          {fields.map((field) => <label key={field.name} className={`grid gap-1.5 text-sm ${field.kind === "textarea" ? "md:col-span-2" : ""}`}>
            <span className="font-medium">{field.label}{field.required && " *"}{values[field.name] !== base[field.name] && <span className="ml-2 text-xs text-teal-700">modifié</span>}</span>
            {field.kind === "select" ? <select className="h-9 rounded-lg border bg-background px-2" value={values[field.name]} onChange={(event) => setValues({ ...values, [field.name]: event.target.value })}>{!field.required && <option value="">Non renseigné</option>}{field.options?.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
              : field.kind === "textarea" ? <textarea className="min-h-20 rounded-lg border bg-background px-3 py-2" value={values[field.name]} onChange={(event) => setValues({ ...values, [field.name]: event.target.value })} />
                : <Input type={field.kind === "datetime" ? "datetime-local" : field.kind === "date" ? "date" : "text"} required={field.required} value={values[field.name]} onChange={(event) => setValues({ ...values, [field.name]: event.target.value })} />}
          </label>)}
          <label className="grid gap-1.5 text-sm md:col-span-2"><span className="font-medium">Motif de la correction *</span><Input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Ex. erreur de saisie, résultat confirmé par le test, information du patient…" required minLength={3} /></label>
          <DialogFooter className="md:col-span-2"><Button type="button" variant="outline" onClick={() => setOpen(false)}>Annuler</Button><Button type="submit" disabled={saving || changed.length === 0 || reason.trim().length < 3}>{saving && <Loader2 className="mr-2 size-4 animate-spin" />}Enregistrer la correction</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    {historyOpen && <RevisionHistory patientId={patientId} entryId={entryId} entryLabel={entryLabel} fields={fields} onClose={() => setHistoryOpen(false)} />}
  </div>
}

/** Bouton « Corrigé N fois » seul, pour une entrée modifiée par un autre formulaire (ex. fiche diagnostic VIH). */
export function RevisionHistoryButton({ patientId, entryId, entryLabel, fields, count }: { patientId: string; entryId: string; entryLabel: string; fields: CorrectionField[]; count: number }) {
  const [open, setOpen] = useState(false)
  if (!count) return null
  return <>
    <Button type="button" size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setOpen(true)}><History className="mr-1.5 size-3.5" />Modifié {count} fois</Button>
    {open && <RevisionHistory patientId={patientId} entryId={entryId} entryLabel={entryLabel} fields={fields} onClose={() => setOpen(false)} />}
  </>
}

function RevisionHistory({ patientId, entryId, entryLabel, fields, onClose }: { patientId: string; entryId: string; entryLabel: string; fields: CorrectionField[]; onClose: () => void }) {
  const query = useQuery({ queryKey: ["record-revisions", patientId, entryId], queryFn: () => api.get<{ revisions: Revision[] }>(`/patients/${patientId}/revisions/${entryId}`) })
  // Le motif de consultation est stocké dans la colonne `reason` : on retrouve le champ par son nom de colonne.
  const fieldOf = (name: string) => fields.find((field) => field.name === name)
  return <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader><DialogTitle>Historique des corrections</DialogTitle><DialogDescription>{entryLabel} · de la plus récente à la plus ancienne.</DialogDescription></DialogHeader>
      {query.isLoading ? <Loader2 className="mx-auto size-5 animate-spin" /> : query.isError ? <p className="text-sm text-destructive">Impossible de charger l’historique.</p> :
        <ol className="space-y-3">{query.data?.revisions.map((revision) => <li key={revision.id} className="rounded-lg border p-3 text-sm">
          <p className="font-medium">{new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(revision.createdAt))} · {revision.actorName}</p>
          <p className="mt-1 text-muted-foreground">Motif : {revision.reason}</p>
          <ul className="mt-2 space-y-1">{revision.changedFields.map((name) => <li key={name}><span className="font-medium">{fieldOf(name)?.label ?? name}</span> : <span className="text-muted-foreground line-through">{display(revision.previousValues[name], fieldOf(name))}</span> → {display(revision.newValues[name], fieldOf(name))}</li>)}</ul>
        </li>)}</ol>}
    </DialogContent>
  </Dialog>
}
