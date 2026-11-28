import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Check, FlaskConical, Leaf, Loader2, Pencil, Plus, Search, X } from "lucide-react"
import { toast } from "sonner"
import { api } from "@/lib/api"
import { authClient } from "@/lib/auth-client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"

type Kind = "DRUG" | "PLANT" | "SUPPLEMENT" | "ALCOHOL" | "FOOD"
type Substance = { id: string; normalizedName: string; synonyms: string[]; kind: Kind; description: string | null }
type Source = { id: string; name: string; publisher: string | null; reference: string | null; status: string }
type InteractionRow = {
  interaction: { id: string; severity: string; interactionType: string; description: string; clinicalConsequence: string | null; recommendation: string | null; status: string; lastVerifiedAt: string | null }
  ingredientA: string; ingredientB: string; sourceName: string; sourcePublisher: string | null; sourceReference: string | null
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
const errorText = (error: unknown) => error instanceof Error ? error.message : "Réessayez."
const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1)

/**
 * Base de connaissances des interactions : substances (médicaments, plantes, alcool…) et interactions documentées avec leur source.
 * C'est elle qu'utilisent le contrôle à la prescription et l'analyse de ce que les patients prennent en plus.
 */
export default function Interactions() {
  const { data: session } = authClient.useSession()
  const superadmin = String(session?.user.role ?? "").split(",").map((role) => role.trim()).includes("superadmin")
  const [tab, setTab] = useState<"interactions" | "substances">("interactions")
  return <main className="space-y-5 px-4 py-6 md:px-8 lg:px-10">
    <header>
      <h1 className="flex items-center gap-2 text-2xl font-bold"><FlaskConical className="size-6 text-teal-700" />Substances et interactions</h1>
      <p className="text-sm text-muted-foreground">Utilisées par le contrôle à la prescription et par l’analyse de ce que les patients déclarent prendre en plus. N’ajoutez que des informations tirées d’une source identifiée.</p>
    </header>
    <nav className="flex gap-2 border-b pb-2">
      {([["interactions", "Interactions"], ["substances", "Substances"]] as const).map(([id, label]) => <button key={id} type="button" onClick={() => setTab(id)}
        className={`rounded-lg px-3 py-2 text-sm ${tab === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}>{label}</button>)}
    </nav>
    {tab === "interactions" ? <InteractionsTab superadmin={superadmin} /> : <SubstancesTab />}
  </main>
}

/* ---------- Interactions ---------- */

function InteractionsTab({ superadmin }: { superadmin: boolean }) {
  const client = useQueryClient()
  const [filter, setFilter] = useState("")
  const [creating, setCreating] = useState(false)
  const query = useQuery({ queryKey: ["drug-interactions"], queryFn: () => api.get<{ items: InteractionRow[] }>("/drug-interactions") })
  const review = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.patch<{ message: string }>(`/drug-interactions/${id}/review`, { status }),
    onSuccess: (result) => { toast.success(result.message); return client.invalidateQueries({ queryKey: ["drug-interactions"] }) },
    onError: (error) => toast.error("Action impossible", { description: errorText(error) }),
  })
  const term = filter.trim().toLowerCase()
  const rows = (query.data?.items ?? []).filter((row) => !term || `${row.ingredientA} ${row.ingredientB} ${row.interaction.description}`.toLowerCase().includes(term))

  return <div className="space-y-4">
    <div className="flex flex-col gap-2 sm:flex-row">
      <div className="relative flex-1"><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" /><Input className="pl-9" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Rechercher une substance…" /></div>
      {superadmin && !creating && <Button onClick={() => setCreating(true)}><Plus className="mr-1.5 size-4" />Nouvelle interaction</Button>}
    </div>
    {!superadmin && <p className="text-xs text-muted-foreground">Seul le superadmin peut ajouter ou valider une interaction. Signalez-lui une interaction manquante avec sa source.</p>}
    {creating && <InteractionForm onDone={() => setCreating(false)} />}
    {query.isLoading ? <Skeleton className="h-40 w-full" />
      : !rows.length ? <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">{term ? "Aucune interaction pour cette recherche." : "Aucune interaction enregistrée."}</p>
        : <div className="space-y-3">{rows.map((row) => <Card key={row.interaction.id} className={row.interaction.status === "REJECTED" ? "opacity-60" : undefined}><CardContent className="p-4">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold">{capitalize(row.ingredientA)} + {row.ingredientB}</p>
            <Badge variant="outline" className={severityStyles[row.interaction.severity]}>{severityLabels[row.interaction.severity] ?? row.interaction.severity}</Badge>
            <Badge variant={row.interaction.status === "VALIDATED" ? "secondary" : "outline"}>{statusLabels[row.interaction.status] ?? row.interaction.status}</Badge>
            <span className="text-xs text-muted-foreground">{typeLabels[row.interaction.interactionType] ?? row.interaction.interactionType}</span>
          </div>
          <p className="mt-2 text-sm">{[row.interaction.description, row.interaction.clinicalConsequence].filter(Boolean).join(" ")}</p>
          {row.interaction.recommendation && <p className="mt-1 text-sm text-teal-800 dark:text-teal-300">Conduite à tenir : {row.interaction.recommendation}</p>}
          <p className="mt-1 text-xs text-muted-foreground">Source : {[row.sourceName, row.sourcePublisher, row.sourceReference].filter(Boolean).join(" · ")}</p>
          {superadmin && <div className="mt-3 flex flex-wrap gap-2">
            {row.interaction.status !== "VALIDATED" && <Button size="sm" variant="outline" disabled={review.isPending} onClick={() => review.mutate({ id: row.interaction.id, status: "VALIDATED" })}><Check className="mr-1.5 size-4" />Valider</Button>}
            {row.interaction.status !== "REJECTED" && <Button size="sm" variant="outline" disabled={review.isPending} onClick={() => review.mutate({ id: row.interaction.id, status: "REJECTED" })}><X className="mr-1.5 size-4" />Rejeter</Button>}
            {row.interaction.status === "REJECTED" && <Button size="sm" variant="ghost" disabled={review.isPending} onClick={() => review.mutate({ id: row.interaction.id, status: "PENDING_REVIEW" })}>Remettre à vérifier</Button>}
          </div>}
        </CardContent></Card>)}</div>}
  </div>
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

function InteractionForm({ onDone }: { onDone: () => void }) {
  const client = useQueryClient()
  const sources = useQuery({ queryKey: ["drug-information-sources"], queryFn: () => api.get<{ items: Source[] }>("/drug-information-sources") })
  const [a, setA] = useState<Substance | null>(null)
  const [b, setB] = useState<Substance | null>(null)
  const [form, setForm] = useState({ interactionType: "PHARMACOKINETIC", severity: "PRECAUTION", description: "", clinicalConsequence: "", recommendation: "", sourceId: "" })
  const [newSource, setNewSource] = useState({ name: "", publisher: "", reference: "" })
  const [saving, setSaving] = useState(false)
  const set = (key: keyof typeof form, value: string) => setForm((current) => ({ ...current, [key]: value }))
  const creatingSource = form.sourceId === "NEW"
  const valid = a && b && a.id !== b.id && form.description.trim() && (creatingSource ? newSource.name.trim().length >= 2 : form.sourceId)

  const submit = async () => {
    setSaving(true)
    try {
      let sourceId = form.sourceId
      if (creatingSource) {
        const created = await api.post<{ item: Source }>("/drug-information-sources", { name: newSource.name.trim(), ...(newSource.publisher.trim() ? { publisher: newSource.publisher.trim() } : {}), ...(newSource.reference.trim() ? { reference: newSource.reference.trim() } : {}) })
        sourceId = created.item.id
      }
      await api.post("/drug-interactions", {
        ingredientAId: a!.id, ingredientBId: b!.id, interactionType: form.interactionType, severity: form.severity, description: form.description.trim(), sourceId,
        ...(form.clinicalConsequence.trim() ? { clinicalConsequence: form.clinicalConsequence.trim() } : {}),
        ...(form.recommendation.trim() ? { recommendation: form.recommendation.trim() } : {}),
      })
      toast.success("Interaction enregistrée", { description: "Elle est « à vérifier » jusqu’à sa validation. Les patients concernés sont réanalysés." })
      await Promise.all([client.invalidateQueries({ queryKey: ["drug-interactions"] }), client.invalidateQueries({ queryKey: ["drug-information-sources"] })])
      onDone()
    } catch (error) {
      toast.error("Enregistrement impossible", { description: errorText(error) })
    } finally {
      setSaving(false)
    }
  }

  const select = "h-9 rounded-lg border bg-background px-2"
  return <Card><CardHeader><CardTitle className="text-base">Nouvelle interaction</CardTitle><CardDescription>Entre deux substances : médicaments, plantes, alcool, compléments ou aliments.</CardDescription></CardHeader>
    <CardContent><form className="grid gap-3 md:grid-cols-2" onSubmit={(event) => { event.preventDefault(); void submit() }}>
      <SubstancePicker label="Substance A" value={a} onChange={setA} />
      <SubstancePicker label="Substance B" value={b} onChange={setB} />
      <label className="grid gap-1.5 text-sm"><span className="font-medium">Gravité *</span><select className={select} value={form.severity} onChange={(event) => set("severity", event.target.value)}>{Object.entries(severityLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label className="grid gap-1.5 text-sm"><span className="font-medium">Type *</span><select className={select} value={form.interactionType} onChange={(event) => set("interactionType", event.target.value)}>{Object.entries(typeLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label className="grid gap-1.5 text-sm md:col-span-2"><span className="font-medium">Description *</span><textarea className="min-h-16 rounded-lg border bg-background px-3 py-2" value={form.description} onChange={(event) => set("description", event.target.value)} placeholder="Ex. : la plante diminue les concentrations de l’antirétroviral." /></label>
      <label className="grid gap-1.5 text-sm"><span className="font-medium">Conséquence clinique</span><Input value={form.clinicalConsequence} onChange={(event) => set("clinicalConsequence", event.target.value)} placeholder="Risque d’échec virologique…" /></label>
      <label className="grid gap-1.5 text-sm"><span className="font-medium">Conduite à tenir</span><Input value={form.recommendation} onChange={(event) => set("recommendation", event.target.value)} placeholder="Arrêter la plante, contrôler la charge virale…" /></label>
      <label className="grid gap-1.5 text-sm md:col-span-2"><span className="font-medium">Source *</span>
        <select className={select} value={form.sourceId} onChange={(event) => set("sourceId", event.target.value)}>
          <option value="">Choisir une source…</option>
          {(sources.data?.items ?? []).map((source) => <option key={source.id} value={source.id}>{source.name}{source.publisher ? ` · ${source.publisher}` : ""}</option>)}
          <option value="NEW">+ Nouvelle source</option>
        </select>
      </label>
      {creatingSource && <div className="grid gap-3 rounded-lg border p-3 md:col-span-2 md:grid-cols-3">
        <Input value={newSource.name} onChange={(event) => setNewSource({ ...newSource, name: event.target.value })} placeholder="Titre (ex. : Liverpool HIV Interactions)" />
        <Input value={newSource.publisher} onChange={(event) => setNewSource({ ...newSource, publisher: event.target.value })} placeholder="Éditeur" />
        <Input value={newSource.reference} onChange={(event) => setNewSource({ ...newSource, reference: event.target.value })} placeholder="Référence, lien, date de consultation" />
      </div>}
      <div className="flex gap-2 md:col-span-2">
        <Button type="submit" disabled={saving || !valid}>{saving && <Loader2 className="mr-1.5 size-4 animate-spin" />}Enregistrer</Button>
        <Button type="button" variant="ghost" onClick={onDone}>Annuler</Button>
      </div>
    </form></CardContent>
  </Card>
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
