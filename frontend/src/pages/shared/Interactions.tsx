import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Check, FileUp, FlaskConical, History, Leaf, Loader2, Pencil, Plus, Search, ShieldCheck, UserCheck, X } from "lucide-react"
import { toast } from "sonner"
import { api } from "@/lib/api"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { errorText, formatDateTime } from "@/lib/format"
import { Skeleton } from "@/components/ui/skeleton"
import { DemoCatalogBanner } from "@/components/drug/DemoCatalogBanner"
import { useDrugKnowledgeStatus, type DrugKnowledgeStatus } from "@/hooks/use-drug-knowledge"

type Kind = "DRUG" | "PLANT" | "SUPPLEMENT" | "ALCOHOL" | "FOOD"
type Substance = { id: string; normalizedName: string; synonyms: string[]; kind: Kind; description: string | null }
type Source = { id: string; name: string; publisher: string | null; reference: string | null; status: string }
type TherapeuticClass = { id: string; code: string | null; name: string }
type Interaction = {
  id: string; severity: string; interactionType: string; description: string; mechanism: string | null; clinicalConsequence: string | null; recommendation: string | null
  conditions: string | null; status: string; lastVerifiedAt: string | null; sourceId: string; sourcePublishedAt: string | null; classBId: string | null
  createdByUserId: string | null; updatedByUserId: string | null
}
type InteractionRow = {
  interaction: Interaction
  ingredientA: string; ingredientB: string | null; classB: string | null; sourceName: string; sourcePublisher: string | null; sourceReference: string | null
  createdByName: string | null; updatedByName: string | null
}

const kindLabels: Record<Kind, string> = { DRUG: "Médicament", PLANT: "Plante", SUPPLEMENT: "Complément", ALCOHOL: "Alcool", FOOD: "Aliment" }
const severityLabels: Record<string, string> = { CONTRAINDICATED: "Contre-indiqué", NOT_RECOMMENDED: "Déconseillé", PRECAUTION: "Précaution", CONSIDER: "À prendre en compte", INSUFFICIENT_DATA: "Données insuffisantes" }
const severityStyles: Record<string, string> = {
  CONTRAINDICATED: "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200",
  NOT_RECOMMENDED: "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200",
  PRECAUTION: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200",
}
const typeLabels: Record<string, string> = { PHARMACOKINETIC: "Pharmacocinétique", PHARMACODYNAMIC: "Pharmacodynamique", ADDITIVE_ADVERSE_EFFECT: "Effets indésirables additifs", ABSORPTION: "Absorption", METABOLISM: "Métabolisme", ELIMINATION: "Élimination", OTHER: "Autre" }
const statusLabels: Record<string, string> = { PENDING_REVIEW: "À vérifier", VALIDATED: "Validée", REJECTED: "Rejetée" }
const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1)
const select = "h-9 rounded-lg border bg-background px-2"

type Tab = "interactions" | "import" | "conditions" | "substances" | "referents"

/**
 * Base de connaissances des interactions : substances, interactions (substance × substance ou × classe), contre-indications
 * et précautions, avec leur source. Saisie et import par le superadmin ou un référent pharmacovigilance ; validation par
 * une autre personne (double contrôle). MedTrack n'invente aucune donnée : tout vient d'une source identifiée.
 */
export default function Interactions() {
  const status = useDrugKnowledgeStatus()
  const [tab, setTab] = useState<Tab>("interactions")
  const tabs: [Tab, string][] = [["interactions", "Interactions"], ...(status.data?.canEdit ? [["import", "Importer"] as [Tab, string]] : []), ["conditions", "Contre-indications et précautions"], ["substances", "Substances"], ...(status.data?.isSuperadmin ? [["referents", "Référents"] as [Tab, string]] : [])]
  return <main className="space-y-5 px-4 py-6 md:px-8 lg:px-10">
    <header>
      <h1 className="flex items-center gap-2 text-2xl font-bold"><FlaskConical className="size-6 text-teal-700" />Substances et interactions</h1>
      <p className="text-sm text-muted-foreground">Utilisées par le contrôle à la prescription, la réanalyse des traitements en cours et l’analyse de ce que les patients déclarent prendre en plus. N’ajoutez que des informations tirées d’une source identifiée.</p>
    </header>
    <DemoCatalogBanner />
    <nav className="flex gap-2 overflow-x-auto border-b pb-2">
      {tabs.map(([id, label]) => <button key={id} type="button" onClick={() => setTab(id)}
        className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm ${tab === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}>{label}</button>)}
    </nav>
    {tab === "interactions" && <InteractionsTab status={status.data ?? null} />}
    {tab === "import" && <ImportTab />}
    {tab === "conditions" && <ConditionsTab status={status.data ?? null} />}
    {tab === "substances" && <SubstancesTab />}
    {tab === "referents" && <ReferentsTab />}
  </main>
}

/* ---------- Interactions ---------- */

/** Double contrôle : la personne qui a saisi ou corrigé une entrée ne peut pas la valider (le serveur l'impose aussi). */
const ownEntry = (status: DrugKnowledgeStatus | null, row: Interaction) => Boolean(status && (row.createdByUserId === status.userId || row.updatedByUserId === status.userId))

function InteractionsTab({ status }: { status: DrugKnowledgeStatus | null }) {
  const client = useQueryClient()
  const canEdit = Boolean(status?.canEdit)
  const [filter, setFilter] = useState("")
  const [statusFilter, setStatusFilter] = useState("")
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<InteractionRow | null>(null)
  const [historyOf, setHistoryOf] = useState<string | null>(null)
  const query = useQuery({ queryKey: ["drug-interactions"], queryFn: () => api.get<{ items: InteractionRow[] }>("/drug-interactions") })
  const review = useMutation({
    mutationFn: ({ id, status: next }: { id: string; status: string }) => api.patch<{ message: string }>(`/drug-interactions/${id}/review`, { status: next }),
    onSuccess: (result) => { toast.success(result.message); return client.invalidateQueries({ queryKey: ["drug-interactions"] }) },
    onError: (error) => toast.error("Action impossible", { description: errorText(error) }),
  })
  const term = filter.trim().toLowerCase()
  const rows = (query.data?.items ?? []).filter((row) => (!statusFilter || row.interaction.status === statusFilter) && (!term || `${row.ingredientA} ${row.ingredientB ?? ""} ${row.classB ?? ""} ${row.interaction.description}`.toLowerCase().includes(term)))
  const pending = (query.data?.items ?? []).filter((row) => row.interaction.status === "PENDING_REVIEW").length

  return <div className="space-y-4">
    <div className="flex flex-col gap-2 sm:flex-row">
      <div className="relative flex-1"><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" /><Input className="pl-9" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Rechercher une substance ou une classe…" /></div>
      <select aria-label="Statut" className={`${select} text-sm`} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">Tous les statuts</option><option value="PENDING_REVIEW">À vérifier ({pending})</option><option value="VALIDATED">Validées</option><option value="REJECTED">Rejetées</option></select>
      {canEdit && !creating && !editing && <Button onClick={() => setCreating(true)}><Plus className="mr-1.5 size-4" />Nouvelle interaction</Button>}
    </div>
    {!canEdit && <p className="text-xs text-muted-foreground">Seuls le superadmin et les référents pharmacovigilance ajoutent ou valident une interaction. Signalez-leur une interaction manquante avec sa source.</p>}
    {canEdit && <p className="text-xs text-muted-foreground">Double contrôle : une interaction saisie ou corrigée par vous doit être validée par une autre personne. Une interaction « à vérifier » grave exige déjà une justification à la prescription.</p>}
    {creating && <InteractionForm onDone={() => setCreating(false)} />}
    {editing && <InteractionForm current={editing} onDone={() => setEditing(null)} />}
    {query.isLoading ? <Skeleton className="h-40 w-full" />
      : !rows.length ? <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">{term || statusFilter ? "Aucune interaction pour cette recherche." : "Aucune interaction enregistrée."}</p>
        : <div className="space-y-3">{rows.map((row) => {
          const mine = ownEntry(status, row.interaction)
          return <Card key={row.interaction.id} className={row.interaction.status === "REJECTED" ? "opacity-60" : undefined}><CardContent className="p-4">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-semibold">{capitalize(row.ingredientA)} + {row.ingredientB ?? <span>classe <span className="italic">{row.classB}</span></span>}</p>
              <Badge variant="outline" className={severityStyles[row.interaction.severity]}>{severityLabels[row.interaction.severity] ?? row.interaction.severity}</Badge>
              <Badge variant={row.interaction.status === "VALIDATED" ? "secondary" : "outline"}>{statusLabels[row.interaction.status] ?? row.interaction.status}</Badge>
              <span className="text-xs text-muted-foreground">{typeLabels[row.interaction.interactionType] ?? row.interaction.interactionType}</span>
            </div>
            <p className="mt-2 text-sm">{[row.interaction.description, row.interaction.clinicalConsequence].filter(Boolean).join(" ")}</p>
            {row.interaction.recommendation && <p className="mt-1 text-sm text-teal-800 dark:text-teal-300">Conduite à tenir : {row.interaction.recommendation}</p>}
            <p className="mt-1 text-xs text-muted-foreground">Source : {[row.sourceName, row.sourcePublisher, row.sourceReference].filter(Boolean).join(" · ")}{row.createdByName ? ` · saisie par ${row.createdByName}` : ""}{row.updatedByName ? ` · corrigée par ${row.updatedByName}` : ""}{row.interaction.lastVerifiedAt ? ` · revue le ${formatDateTime(row.interaction.lastVerifiedAt)}` : ""}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" onClick={() => setHistoryOf(historyOf === row.interaction.id ? null : row.interaction.id)}><History className="mr-1.5 size-4" />Historique</Button>
              {canEdit && <>
                <Button size="sm" variant="outline" onClick={() => { setCreating(false); setEditing(row) }}><Pencil className="mr-1.5 size-4" />Corriger</Button>
                {row.interaction.status !== "VALIDATED" && <Button size="sm" variant="outline" disabled={review.isPending || mine} title={mine ? "Vous avez saisi ou corrigé cette interaction : une autre personne doit la valider." : undefined} onClick={() => review.mutate({ id: row.interaction.id, status: "VALIDATED" })}><Check className="mr-1.5 size-4" />Valider</Button>}
                {row.interaction.status !== "REJECTED" && <Button size="sm" variant="outline" disabled={review.isPending} onClick={() => review.mutate({ id: row.interaction.id, status: "REJECTED" })}><X className="mr-1.5 size-4" />Rejeter</Button>}
                {row.interaction.status === "REJECTED" && <Button size="sm" variant="ghost" disabled={review.isPending} onClick={() => review.mutate({ id: row.interaction.id, status: "PENDING_REVIEW" })}>Remettre à vérifier</Button>}
              </>}
            </div>
            {mine && row.interaction.status !== "VALIDATED" && <p className="mt-1 text-xs text-muted-foreground">Saisie ou corrigée par vous : une autre personne doit la valider.</p>}
            {historyOf === row.interaction.id && <InteractionHistory id={row.interaction.id} />}
          </CardContent></Card>
        })}</div>}
  </div>
}

type Revision = { id: string; changedFields: string[]; previousValues: Record<string, unknown>; newValues: Record<string, unknown>; reason: string; actorName: string; createdAt: string }
type Review = { id: string; previousStatus: string | null; newStatus: string; note: string | null; reviewerName: string; createdAt: string }
const FIELD_LABELS: Record<string, string> = { interactionType: "Type", severity: "Gravité", description: "Description", mechanism: "Mécanisme", clinicalConsequence: "Conséquence", recommendation: "Conduite à tenir", conditions: "Conditions", sourceId: "Source", sourcePublishedAt: "Date de la source" }
const valueLabel = (field: string, value: unknown) => value === null || value === undefined || value === "" ? "—" : field === "severity" ? severityLabels[String(value)] ?? String(value) : field === "interactionType" ? typeLabels[String(value)] ?? String(value) : String(value)

function InteractionHistory({ id }: { id: string }) {
  const query = useQuery({ queryKey: ["drug-interaction-history", id], queryFn: () => api.get<{ revisions: Revision[]; reviews: Review[] }>(`/drug-interactions/${id}/history`) })
  if (query.isLoading) return <Skeleton className="mt-3 h-16 w-full" />
  const events = [
    ...(query.data?.revisions ?? []).map((item) => ({ at: item.createdAt, text: `${item.actorName} a corrigé : ${item.changedFields.map((field) => `${FIELD_LABELS[field] ?? field} « ${valueLabel(field, item.previousValues[field])} » → « ${valueLabel(field, item.newValues[field])} »`).join(" ; ")}. Motif : ${item.reason}` })),
    ...(query.data?.reviews ?? []).filter((item) => !item.note?.startsWith("Correction :")).map((item) => ({ at: item.createdAt, text: `${item.reviewerName} : ${statusLabels[item.previousStatus ?? ""] ?? "—"} → ${statusLabels[item.newStatus] ?? item.newStatus}${item.note ? ` (${item.note})` : ""}` })),
  ].sort((a, b) => b.at.localeCompare(a.at))
  return <ul className="mt-3 space-y-1.5 rounded-lg bg-muted/50 p-3 text-xs">{events.length ? events.map((event, index) => <li key={index}><span className="text-muted-foreground">{formatDateTime(event.at)}</span> — {event.text}</li>) : <li className="text-muted-foreground">Aucune correction ni relecture enregistrée.</li>}</ul>
}

/** Choix d'une substance par recherche (nom ou synonyme). */
function SubstancePicker({ label, value, onChange }: { label: string; value: Substance | null; onChange: (value: Substance | null) => void }) {
  const [search, setSearch] = useState("")
  const query = useQuery({
    queryKey: ["active-ingredients", search], enabled: search.trim().length >= 2 && !value,
    queryFn: () => api.get<{ items: Substance[] }>(`/active-ingredients?search=${encodeURIComponent(search.trim())}`),
  })
  return <div className="grid gap-1.5 text-sm">
    <span className="font-medium">{label} *</span>
    {value ? <div className="flex items-center gap-2 rounded-lg border px-3 py-2"><span className="flex-1">{capitalize(value.normalizedName)}</span><Badge variant="outline">{kindLabels[value.kind]}</Badge><button type="button" aria-label="Changer" onClick={() => onChange(null)}><X className="size-4" /></button></div>
      : <>
        <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tapez au moins 2 lettres" />
        {(query.data?.items ?? []).length > 0 && <div className="flex flex-wrap gap-1.5">{query.data!.items.slice(0, 10).map((item) => <button key={item.id} type="button" className="rounded-full border px-2.5 py-1 text-xs hover:bg-muted" onClick={() => onChange(item)}>{capitalize(item.normalizedName)} · {kindLabels[item.kind]}</button>)}</div>}
        {query.data && !query.data.items.length && <p className="text-xs text-muted-foreground">Aucune substance : créez-la d’abord dans l’onglet Substances.</p>}
      </>}
  </div>
}

function SourceSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const sources = useQuery({ queryKey: ["drug-information-sources"], queryFn: () => api.get<{ items: Source[] }>("/drug-information-sources") })
  return <select className={select} value={value} onChange={(event) => onChange(event.target.value)}>
    <option value="">Choisir une source…</option>
    {(sources.data?.items ?? []).map((source) => <option key={source.id} value={source.id}>{source.name}{source.publisher ? ` · ${source.publisher}` : ""}</option>)}
    <option value="NEW">+ Nouvelle source</option>
  </select>
}

function NewSourceFields({ value, onChange }: { value: { name: string; publisher: string; reference: string }; onChange: (value: { name: string; publisher: string; reference: string }) => void }) {
  return <div className="grid gap-3 rounded-lg border p-3 md:col-span-2 md:grid-cols-3">
    <Input value={value.name} onChange={(event) => onChange({ ...value, name: event.target.value })} placeholder="Titre (ex. : recommandations nationales VIH 2024)" />
    <Input value={value.publisher} onChange={(event) => onChange({ ...value, publisher: event.target.value })} placeholder="Éditeur" />
    <Input value={value.reference} onChange={(event) => onChange({ ...value, reference: event.target.value })} placeholder="Référence, lien, date de consultation" />
  </div>
}

const createSource = async (source: { name: string; publisher: string; reference: string }) => (await api.post<{ item: Source }>("/drug-information-sources", { name: source.name.trim(), ...(source.publisher.trim() ? { publisher: source.publisher.trim() } : {}), ...(source.reference.trim() ? { reference: source.reference.trim() } : {}) })).item.id

/** Création (substance × substance ou × classe) ou correction du contenu d'une interaction existante (motif obligatoire). */
function InteractionForm({ current, onDone }: { current?: InteractionRow; onDone: () => void }) {
  const client = useQueryClient()
  const classes = useQuery({ queryKey: ["therapeutic-classes"], queryFn: () => api.get<{ items: TherapeuticClass[] }>("/therapeutic-classes") })
  const [a, setA] = useState<Substance | null>(null)
  const [b, setB] = useState<Substance | null>(null)
  const [target, setTarget] = useState<"substance" | "class">("substance")
  const [classId, setClassId] = useState("")
  const i = current?.interaction
  const [form, setForm] = useState({ interactionType: i?.interactionType ?? "PHARMACOKINETIC", severity: i?.severity ?? "PRECAUTION", description: i?.description ?? "", mechanism: i?.mechanism ?? "", clinicalConsequence: i?.clinicalConsequence ?? "", recommendation: i?.recommendation ?? "", conditions: i?.conditions ?? "", sourceId: i?.sourceId ?? "", reason: "" })
  const [newSource, setNewSource] = useState({ name: "", publisher: "", reference: "" })
  const [saving, setSaving] = useState(false)
  const set = (key: keyof typeof form, value: string) => setForm((state) => ({ ...state, [key]: value }))
  const creatingSource = form.sourceId === "NEW"
  const sourceOk = creatingSource ? newSource.name.trim().length >= 2 : Boolean(form.sourceId)
  const pairOk = current ? true : Boolean(a && (target === "class" ? classId : b && a.id !== b.id))
  const valid = pairOk && form.description.trim() && sourceOk && (!current || form.reason.trim().length >= 3)
  const optional = (key: "mechanism" | "clinicalConsequence" | "recommendation" | "conditions") => form[key].trim() ? { [key]: form[key].trim() } : {}

  const submit = async () => {
    setSaving(true)
    try {
      const sourceId = creatingSource ? await createSource(newSource) : form.sourceId
      const content = { interactionType: form.interactionType, severity: form.severity, description: form.description.trim(), sourceId, ...optional("mechanism"), ...optional("clinicalConsequence"), ...optional("recommendation"), ...optional("conditions") }
      const result = current
        ? await api.put<{ message: string }>(`/drug-interactions/${current.interaction.id}`, { ...content, reason: form.reason.trim() })
        : await api.post<{ message: string }>("/drug-interactions", { ingredientAId: a!.id, ...(target === "class" ? { classBId: classId } : { ingredientBId: b!.id }), ...content })
      toast.success(result.message)
      await Promise.all([client.invalidateQueries({ queryKey: ["drug-interactions"] }), client.invalidateQueries({ queryKey: ["drug-information-sources"] }), client.invalidateQueries({ queryKey: ["drug-interaction-history"] })])
      onDone()
    } catch (error) {
      toast.error("Enregistrement impossible", { description: errorText(error) })
    } finally {
      setSaving(false)
    }
  }

  return <Card><CardHeader><CardTitle className="text-base">{current ? `Corriger : ${capitalize(current.ingredientA)} + ${current.ingredientB ?? `classe ${current.classB}`}` : "Nouvelle interaction"}</CardTitle><CardDescription>{current ? "La paire ne change pas (créez une autre interaction sinon). La correction est historisée et l’interaction repasse « à vérifier »." : "Entre deux substances, ou entre une substance et toute une classe thérapeutique (ex. : rifampicine × inhibiteurs de protéase)."}</CardDescription></CardHeader>
    <CardContent><form className="grid gap-3 md:grid-cols-2" onSubmit={(event) => { event.preventDefault(); void submit() }}>
      {!current && <>
        <SubstancePicker label="Substance A" value={a} onChange={setA} />
        <div className="grid gap-1.5 text-sm">
          <div className="flex gap-3"><label className="flex items-center gap-1.5"><input type="radio" checked={target === "substance"} onChange={() => setTarget("substance")} />Substance B</label><label className="flex items-center gap-1.5"><input type="radio" checked={target === "class"} onChange={() => setTarget("class")} />Classe thérapeutique</label></div>
          {target === "substance" ? <SubstancePicker label="Substance B" value={b} onChange={setB} />
            : <label className="grid gap-1.5"><span className="font-medium">Classe *</span><select className={select} value={classId} onChange={(event) => setClassId(event.target.value)}><option value="">Choisir une classe…</option>{(classes.data?.items ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
        </div>
      </>}
      <label className="grid gap-1.5 text-sm"><span className="font-medium">Gravité *</span><select className={select} value={form.severity} onChange={(event) => set("severity", event.target.value)}>{Object.entries(severityLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label className="grid gap-1.5 text-sm"><span className="font-medium">Type *</span><select className={select} value={form.interactionType} onChange={(event) => set("interactionType", event.target.value)}>{Object.entries(typeLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label className="grid gap-1.5 text-sm md:col-span-2"><span className="font-medium">Description *</span><textarea className="min-h-16 rounded-lg border bg-background px-3 py-2" value={form.description} onChange={(event) => set("description", event.target.value)} placeholder="Telle que décrite par la source." /></label>
      <label className="grid gap-1.5 text-sm"><span className="font-medium">Mécanisme</span><Input value={form.mechanism} onChange={(event) => set("mechanism", event.target.value)} /></label>
      <label className="grid gap-1.5 text-sm"><span className="font-medium">Conséquence clinique</span><Input value={form.clinicalConsequence} onChange={(event) => set("clinicalConsequence", event.target.value)} /></label>
      <label className="grid gap-1.5 text-sm"><span className="font-medium">Conduite à tenir</span><Input value={form.recommendation} onChange={(event) => set("recommendation", event.target.value)} /></label>
      <label className="grid gap-1.5 text-sm"><span className="font-medium">Conditions</span><Input value={form.conditions} onChange={(event) => set("conditions", event.target.value)} placeholder="Ex. : à forte dose, chez l’insuffisant rénal" /></label>
      <label className="grid gap-1.5 text-sm md:col-span-2"><span className="font-medium">Source *</span><SourceSelect value={form.sourceId} onChange={(value) => set("sourceId", value)} /></label>
      {creatingSource && <NewSourceFields value={newSource} onChange={setNewSource} />}
      {current && <label className="grid gap-1.5 text-sm md:col-span-2"><span className="font-medium">Motif de la correction *</span><Input value={form.reason} onChange={(event) => set("reason", event.target.value)} placeholder="Ex. : mise à jour selon la nouvelle édition de la source" /></label>}
      <div className="flex gap-2 md:col-span-2">
        <Button type="submit" disabled={saving || !valid}>{saving && <Loader2 className="mr-1.5 size-4 animate-spin" />}{current ? "Enregistrer la correction" : "Enregistrer"}</Button>
        <Button type="button" variant="ghost" onClick={onDone}>Annuler</Button>
      </div>
    </form></CardContent>
  </Card>
}

/* ---------- Import CSV ---------- */

type ImportResult = { message: string; valid: number; errors: { line: number; message: string }[]; duplicates: number[]; dryRun: boolean }
const TEMPLATE = "substance_a;substance_b;classe_b;gravite;type;description;mecanisme;consequence;recommandation;conditions\n"

/** Import tout ou rien : vérification d'abord, puis enregistrement « à vérifier » rattaché à la source choisie. */
function ImportTab() {
  const client = useQueryClient()
  const [sourceId, setSourceId] = useState("")
  const [newSource, setNewSource] = useState({ name: "", publisher: "", reference: "" })
  const [csv, setCsv] = useState("")
  const [result, setResult] = useState<ImportResult | null>(null)
  const [busy, setBusy] = useState(false)
  const run = async (dryRun: boolean) => {
    setBusy(true)
    try {
      const id = sourceId === "NEW" ? await createSource(newSource) : sourceId
      if (sourceId === "NEW") { setSourceId(id); await client.invalidateQueries({ queryKey: ["drug-information-sources"] }) }
      const response = await api.post<ImportResult>("/drug-interactions/import", { sourceId: id, csv, dryRun })
      setResult(response)
      if (!dryRun) { toast.success(response.message); setCsv(""); await client.invalidateQueries({ queryKey: ["drug-interactions"] }) }
    } catch (error) {
      const data = (error as { data?: ImportResult }).data
      if (data?.errors) setResult(data)
      else toast.error("Import impossible", { description: errorText(error) })
    } finally { setBusy(false) }
  }
  const ready = csv.trim().length > 0 && (sourceId === "NEW" ? newSource.name.trim().length >= 2 : Boolean(sourceId))
  return <Card><CardHeader><CardTitle className="flex items-center gap-2 text-base"><FileUp className="size-4" />Importer des interactions (CSV)</CardTitle>
    <CardDescription>Préparez le fichier à partir d’une source réelle (recommandations nationales, référentiel d’interactions…). Chaque interaction importée est « à vérifier » et doit être validée par une autre personne.</CardDescription></CardHeader>
    <CardContent className="space-y-3 text-sm">
      <label className="grid gap-1.5"><span className="font-medium">Source de toutes les lignes *</span><SourceSelect value={sourceId} onChange={(value) => { setSourceId(value); setResult(null) }} /></label>
      {sourceId === "NEW" && <div className="grid"><NewSourceFields value={newSource} onChange={setNewSource} /></div>}
      <div className="rounded-lg bg-muted/50 p-3 text-xs">
        <p className="font-medium">Colonnes (séparateur « ; » ou « , ») :</p>
        <p className="mt-1 font-mono">substance_a ; substance_b <span className="font-sans">ou</span> classe_b ; gravite ; type ; description ; mecanisme ; consequence ; recommandation ; conditions</p>
        <p className="mt-1 text-muted-foreground">Gravité : contre-indiquée, déconseillée, précaution, à prendre en compte, données insuffisantes. Les substances et classes doivent exister (nom ou synonyme). Obligatoires : substance_a, gravite, description et une cible (substance_b ou classe_b).</p>
        <Button size="sm" variant="link" className="h-auto p-0" onClick={() => setCsv((value) => value || TEMPLATE)}>Insérer l’en-tête</Button>
      </div>
      <label className="grid gap-1.5"><span className="font-medium">Fichier ou contenu CSV *</span>
        <input type="file" accept=".csv,text/csv" className="text-xs" onChange={(event) => { const file = event.target.files?.[0]; if (file) void file.text().then((text) => { setCsv(text); setResult(null) }) }} />
        <textarea className="min-h-40 rounded-lg border bg-background px-3 py-2 font-mono text-xs" value={csv} onChange={(event) => { setCsv(event.target.value); setResult(null) }} placeholder={TEMPLATE} />
      </label>
      {result && <div className={`rounded-lg border p-3 ${result.errors.length ? "border-rose-300 bg-rose-50/60 dark:bg-rose-950/20" : "border-teal-300 bg-teal-50/60 dark:bg-teal-950/20"}`}>
        <p className="font-medium">{result.message}</p>
        {result.duplicates.length > 0 && <p className="mt-1 text-xs">Lignes déjà présentes (ignorées) : {result.duplicates.join(", ")}</p>}
        {result.errors.length > 0 && <ul className="mt-2 max-h-48 list-disc space-y-0.5 overflow-y-auto pl-5 text-xs">{result.errors.map((error) => <li key={error.line}>Ligne {error.line} : {error.message}</li>)}</ul>}
      </div>}
      <div className="flex gap-2">
        <Button variant="outline" disabled={busy || !ready} onClick={() => void run(true)}>{busy && <Loader2 className="mr-1.5 size-4 animate-spin" />}Vérifier le fichier</Button>
        <Button disabled={busy || !ready || !result || !result.dryRun || result.errors.length > 0 || result.valid === 0} onClick={() => void run(false)}>Importer {result?.valid ? `${result.valid} interaction(s)` : ""}</Button>
      </div>
    </CardContent></Card>
}

/* ---------- Contre-indications et précautions ---------- */

type Criteria = { minAge?: number; maxAge?: number; sex?: "F" | "M"; activeTuberculosis?: boolean }
type ConditionRow = { id: string; category: string; description: string; status: string; criteria?: Criteria | null; medicationName: string | null; ingredientName: string | null; sourceName: string }
const criteriaText = (criteria: Criteria | null | undefined) => {
  if (!criteria) return "aucun critère : affichée « à vérifier » sans être confrontée au patient"
  const parts = [criteria.minAge !== undefined ? `âge ≥ ${criteria.minAge}` : null, criteria.maxAge !== undefined ? `âge ≤ ${criteria.maxAge}` : null, criteria.sex ? (criteria.sex === "F" ? "femme" : "homme") : null, criteria.activeTuberculosis ? "tuberculose active" : null].filter(Boolean)
  return parts.length ? parts.join(", ") : "aucun critère"
}

function ConditionsTab({ status }: { status: DrugKnowledgeStatus | null }) {
  const client = useQueryClient()
  const query = useQuery({ queryKey: ["drug-conditions"], queryFn: () => api.get<{ contraindications: ConditionRow[]; precautions: ConditionRow[] }>("/drug-knowledge/conditions") })
  const review = useMutation({
    mutationFn: ({ entity, id, next }: { entity: "contraindications" | "precautions"; id: string; next: string }) => api.patch<{ message: string }>(`/drug-knowledge/${entity}/${id}/review`, { status: next }),
    onSuccess: (result) => { toast.success(result.message); return client.invalidateQueries({ queryKey: ["drug-conditions"] }) },
    onError: (error) => toast.error("Action impossible", { description: errorText(error) }),
  })
  const canEdit = Boolean(status?.canEdit)
  if (query.isLoading) return <Skeleton className="h-40 w-full" />
  const list = (entity: "contraindications" | "precautions", rows: ConditionRow[]) => rows.length ? <div className="space-y-2">{rows.map((row) => <Card key={row.id}><CardContent className="p-4 text-sm">
    <div className="flex flex-wrap items-center gap-2"><p className="font-semibold">{row.medicationName ?? capitalize(row.ingredientName ?? "—")}</p><Badge variant="outline">{row.category}</Badge><Badge variant={row.status === "VALIDATED" ? "secondary" : "outline"}>{statusLabels[row.status] ?? row.status}</Badge></div>
    <p className="mt-1">{row.description}</p>
    {entity === "contraindications" && <p className="mt-1 text-xs"><span className="font-medium">Confrontée au patient :</span> {criteriaText(row.criteria)}</p>}
    <p className="mt-1 text-xs text-muted-foreground">Source : {row.sourceName}</p>
    {canEdit && <div className="mt-2 flex flex-wrap gap-2">
      {entity === "contraindications" && <CriteriaEditor row={row} />}
      {row.status !== "VALIDATED" && <Button size="sm" variant="outline" disabled={review.isPending} onClick={() => review.mutate({ entity, id: row.id, next: "VALIDATED" })}><Check className="mr-1.5 size-4" />Valider</Button>}
      {row.status !== "REJECTED" && <Button size="sm" variant="outline" disabled={review.isPending} onClick={() => review.mutate({ entity, id: row.id, next: "REJECTED" })}><X className="mr-1.5 size-4" />Rejeter</Button>}
    </div>}
  </CardContent></Card>)}</div> : <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Aucune entrée. Elles se saisissent sur la fiche du médicament, avec une source.</p>
  return <div className="space-y-5">
    <p className="text-xs text-muted-foreground">Une contre-indication avec critères (âge, sexe, tuberculose active) est confrontée au patient : si elle s’applique, la prescription exige une justification. Sans critère, elle s’affiche « à vérifier ». Les précautions s’affichent pour information.</p>
    <section className="space-y-2"><h2 className="font-semibold">Contre-indications</h2>{list("contraindications", query.data?.contraindications ?? [])}</section>
    <section className="space-y-2"><h2 className="font-semibold">Précautions d’emploi</h2>{list("precautions", query.data?.precautions ?? [])}</section>
  </div>
}

function CriteriaEditor({ row }: { row: ConditionRow }) {
  const client = useQueryClient()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ minAge: row.criteria?.minAge?.toString() ?? "", maxAge: row.criteria?.maxAge?.toString() ?? "", sex: row.criteria?.sex ?? "", tb: Boolean(row.criteria?.activeTuberculosis), reason: "" })
  const save = useMutation({
    mutationFn: () => {
      const criteria: Criteria = { ...(form.minAge ? { minAge: Number(form.minAge) } : {}), ...(form.maxAge ? { maxAge: Number(form.maxAge) } : {}), ...(form.sex ? { sex: form.sex as "F" | "M" } : {}), ...(form.tb ? { activeTuberculosis: true } : {}) }
      return api.patch<{ message: string }>(`/drug-knowledge/contraindications/${row.id}/criteria`, { criteria: Object.keys(criteria).length ? criteria : null, reason: form.reason.trim() })
    },
    onSuccess: (result) => { toast.success(result.message); setOpen(false); return client.invalidateQueries({ queryKey: ["drug-conditions"] }) },
    onError: (error) => toast.error("Enregistrement impossible", { description: errorText(error) }),
  })
  if (!open) return <Button size="sm" variant="outline" onClick={() => setOpen(true)}><Pencil className="mr-1.5 size-4" />Critères</Button>
  return <form className="grid w-full gap-2 rounded-lg border p-3 sm:grid-cols-4" onSubmit={(event) => { event.preventDefault(); save.mutate() }}>
    <Input type="number" min={0} max={130} placeholder="Âge min." value={form.minAge} onChange={(event) => setForm({ ...form, minAge: event.target.value })} aria-label="Âge minimal" />
    <Input type="number" min={0} max={130} placeholder="Âge max." value={form.maxAge} onChange={(event) => setForm({ ...form, maxAge: event.target.value })} aria-label="Âge maximal" />
    <select className={`${select} text-sm`} value={form.sex} onChange={(event) => setForm({ ...form, sex: event.target.value as "" | "F" | "M" })} aria-label="Sexe"><option value="">Tout sexe</option><option value="F">Femme</option><option value="M">Homme</option></select>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.tb} onChange={(event) => setForm({ ...form, tb: event.target.checked })} />Tuberculose active</label>
    <Input className="sm:col-span-3" placeholder="Motif (ex. : précisé par la source)" value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} />
    <div className="flex gap-2"><Button size="sm" type="submit" disabled={save.isPending || form.reason.trim().length < 3}>Enregistrer</Button><Button size="sm" type="button" variant="ghost" onClick={() => setOpen(false)}>Annuler</Button></div>
  </form>
}

/* ---------- Référents pharmacovigilance (superadmin) ---------- */

type ReferentRow = { doctorId: string; name: string; email: string; specialty: string; referent: boolean; etablissement: string }

function ReferentsTab() {
  const client = useQueryClient()
  const query = useQuery({ queryKey: ["drug-referents"], queryFn: () => api.get<{ doctors: ReferentRow[] }>("/drug-referents") })
  const toggle = useMutation({
    mutationFn: ({ id, referent }: { id: string; referent: boolean }) => api.put<{ message: string }>(`/drug-referents/${id}`, { referent }),
    onSuccess: (result) => { toast.success(result.message); return client.invalidateQueries({ queryKey: ["drug-referents"] }) },
    onError: (error) => toast.error("Action impossible", { description: errorText(error) }),
  })
  if (query.isLoading) return <Skeleton className="h-40 w-full" />
  return <Card><CardHeader><CardTitle className="flex items-center gap-2 text-base"><ShieldCheck className="size-4" />Référents pharmacovigilance</CardTitle><CardDescription>Les référents saisissent, importent et relisent la base documentaire, partagée par tous les établissements. Une entrée doit toujours être validée par une autre personne que son auteur.</CardDescription></CardHeader>
    <CardContent><ul className="divide-y rounded-xl border">{(query.data?.doctors ?? []).map((doctor) => <li key={doctor.doctorId} className="flex flex-wrap items-center gap-3 p-3 text-sm">
      <div className="min-w-0 flex-1"><p className="font-medium">{doctor.name}{doctor.referent && <Badge variant="secondary" className="ml-2"><UserCheck className="mr-1 size-3" />Référent</Badge>}</p><p className="text-xs text-muted-foreground">{doctor.specialty} · {doctor.etablissement} · {doctor.email}</p></div>
      <Button size="sm" variant={doctor.referent ? "outline" : "default"} disabled={toggle.isPending} onClick={() => toggle.mutate({ id: doctor.doctorId, referent: !doctor.referent })}>{doctor.referent ? "Retirer" : "Désigner"}</Button>
    </li>)}{!query.data?.doctors.length && <li className="p-6 text-center text-sm text-muted-foreground">Aucun médecin actif.</li>}</ul></CardContent></Card>
}

/* ---------- Substances ---------- */

function SubstancesTab() {
  const client = useQueryClient()
  const [search, setSearch] = useState("")
  const [kindFilter, setKindFilter] = useState<"" | Kind>("")
  const query = useQuery({ queryKey: ["active-ingredients", search], queryFn: () => api.get<{ items: Substance[] }>(`/active-ingredients${search.trim() ? `?search=${encodeURIComponent(search.trim())}` : ""}`) })
  const [draft, setDraft] = useState({ name: "", kind: "PLANT" as Kind, synonyms: "" })
  const create = useMutation({
    mutationFn: () => api.post("/active-ingredients", { normalizedName: draft.name.trim(), kind: draft.kind, synonyms: draft.synonyms.split(",").map((item) => item.trim()).filter(Boolean) }),
    onSuccess: () => { toast.success("Substance ajoutée"); setDraft({ name: "", kind: draft.kind, synonyms: "" }); return client.invalidateQueries({ queryKey: ["active-ingredients"] }) },
    onError: (error) => toast.error("Ajout impossible", { description: errorText(error) }),
  })
  const items = (query.data?.items ?? []).filter((item) => !kindFilter || item.kind === kindFilter)

  return <div className="space-y-4">
    <Card><CardContent className="p-4">
      <form className="grid gap-3 md:grid-cols-[1fr_160px_1.4fr_auto]" onSubmit={(event) => { event.preventDefault(); create.mutate() }}>
        <Input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="Nouvelle substance (ex. : kinkéliba)" />
        <select className="h-9 rounded-lg border bg-background px-2 text-sm" value={draft.kind} onChange={(event) => setDraft({ ...draft, kind: event.target.value as Kind })}>{Object.entries(kindLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
        <Input value={draft.synonyms} onChange={(event) => setDraft({ ...draft, synonyms: event.target.value })} placeholder="Synonymes, noms locaux (séparés par des virgules)" />
        <Button type="submit" disabled={create.isPending || draft.name.trim().length < 2}><Plus className="mr-1.5 size-4" />Ajouter</Button>
      </form>
      <p className="mt-2 text-xs text-muted-foreground">Les synonymes servent à reconnaître ce que les patients écrivent : ajoutez les noms locaux et les noms de marque.</p>
    </CardContent></Card>
    <div className="flex flex-col gap-2 sm:flex-row">
      <div className="relative flex-1"><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" /><Input className="pl-9" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher (nom ou synonyme)…" /></div>
      <select aria-label="Type" className="h-9 rounded-lg border bg-background px-2 text-sm" value={kindFilter} onChange={(event) => setKindFilter(event.target.value as "" | Kind)}><option value="">Tous les types</option>{Object.entries(kindLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
    </div>
    {query.isLoading ? <Skeleton className="h-40 w-full" />
      : <ul className="divide-y rounded-xl border">{items.length ? items.map((item) => <SubstanceRow key={item.id} item={item} />) : <li className="p-6 text-center text-sm text-muted-foreground">Aucune substance.</li>}</ul>}
    {(query.data?.items.length ?? 0) >= 100 && <p className="text-xs text-muted-foreground">Seules les 100 premières substances sont affichées : affinez la recherche.</p>}
  </div>
}

function SubstanceRow({ item }: { item: Substance }) {
  const client = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [kind, setKind] = useState<Kind>(item.kind)
  const [synonyms, setSynonyms] = useState(item.synonyms.join(", "))
  const save = useMutation({
    mutationFn: () => api.patch(`/active-ingredients/${item.id}`, { kind, synonyms: synonyms.split(",").map((value) => value.trim()).filter(Boolean) }),
    onSuccess: () => { toast.success("Substance modifiée"); setEditing(false); return client.invalidateQueries({ queryKey: ["active-ingredients"] }) },
    onError: (error) => toast.error("Modification impossible", { description: errorText(error) }),
  })
  if (editing) return <li className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
    <span className="w-48 shrink-0 font-medium">{capitalize(item.normalizedName)}</span>
    <select className="h-9 rounded-lg border bg-background px-2 text-sm" value={kind} onChange={(event) => setKind(event.target.value as Kind)}>{Object.entries(kindLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
    <Input className="flex-1" value={synonyms} onChange={(event) => setSynonyms(event.target.value)} placeholder="Synonymes séparés par des virgules" />
    <div className="flex gap-2"><Button size="sm" disabled={save.isPending} onClick={() => save.mutate()}>Enregistrer</Button><Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Annuler</Button></div>
  </li>
  return <li className="flex items-center gap-3 p-3 text-sm">
    {item.kind === "DRUG" ? <FlaskConical className="size-4 shrink-0 text-muted-foreground" /> : <Leaf className="size-4 shrink-0 text-teal-700" />}
    <div className="min-w-0 flex-1"><p className="font-medium">{capitalize(item.normalizedName)}</p>{item.synonyms.length > 0 && <p className="truncate text-xs text-muted-foreground">{item.synonyms.join(", ")}</p>}</div>
    <Badge variant="outline">{kindLabels[item.kind]}</Badge>
    <Button size="icon" variant="ghost" aria-label={`Modifier ${item.normalizedName}`} onClick={() => setEditing(true)}><Pencil className="size-4" /></Button>
  </li>
}
