import { useState } from "react"
import { parseAsInteger, parseAsString, useQueryState } from "nuqs"
import { useQuery } from "@tanstack/react-query"
import { Archive, ArchiveRestore, Eye, Loader2, Pencil, Pill, Plus, Search, Trash2, ChevronLeft, ChevronRight, X } from "lucide-react"
import { toast } from "sonner"
import { api } from "@/lib/api"
import { authClient } from "@/lib/auth-client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { DemoCatalogBanner } from "@/components/drug/DemoCatalogBanner"
import { Skeleton } from "@/components/ui/skeleton"

type Medication = { id: string; brandName: string; inn: string | null; therapeuticClasses?: string[]; externalCode: string | null; manufacturer: string | null; country: string | null; dosage: string | null; form: string | null; route: string | null; concentration: string | null; packaging: string | null; excipients: string | null; indications: string | null; information: string | null; status: string; createdAt?: string; updatedAt?: string }
type Ingredient = { id: string; normalizedName: string; synonyms?: string[] }
type TherapeuticClass = { id: string; name: string; description?: string | null }
type SafetyItem = { id: string; name?: string; description?: string; status: string; sourceId: string }
type MedicationDetail = Medication & { ingredients: (Ingredient & { quantity: string | null; unit: string | null })[]; classes: TherapeuticClass[]; adverseEffects: SafetyItem[]; contraindications: SafetyItem[]; precautions: SafetyItem[]; sources: { id: string; name: string; publisher: string | null; reference: string | null; status: string; note: string | null }[] }
type FormState = { brandName: string; inn: string; externalCode: string; manufacturer: string; country: string; dosage: string; form: string; route: string; concentration: string; packaging: string; excipients: string; indications: string; information: string; ingredientNames: string; therapeuticClassIds: string[]; adverseEffects: string; contraindications: string; precautions: string; sourceName: string; sourcePublisher: string; sourceReference: string; sourceLicense: string }
const emptyForm: FormState = { brandName: "", inn: "", externalCode: "", manufacturer: "", country: "", dosage: "", form: "", route: "", concentration: "", packaging: "", excipients: "", indications: "", information: "", ingredientNames: "", therapeuticClassIds: [], adverseEffects: "", contraindications: "", precautions: "", sourceName: "", sourcePublisher: "", sourceReference: "", sourceLicense: "" }
const norm = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase()
const splitLines = (value: string) => value.split("\n").map((line) => line.trim()).filter(Boolean)

function Field({ label, value, onChange, multiline = false, required = false, placeholder = "" }: { label: string; value: string; onChange: (value: string) => void; multiline?: boolean; required?: boolean; placeholder?: string }) {
  return <label className="grid gap-1.5 text-sm"><span className="font-medium">{label}{required && <span className="text-destructive"> *</span>}</span>{multiline ? <textarea className="min-h-24 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} /> : <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />}</label>
}

export default function MedicationLibrary() {
  // Seul le superadmin peut supprimer définitivement une fiche (règle appliquée aussi par l'API).
  const { data: session } = authClient.useSession()
  const canDelete = String(session?.user.role ?? "").split(",").map((role) => role.trim()).includes("superadmin")
  const [search, setSearch] = useQueryState("search", parseAsString.withDefault("").withOptions({ shallow: true }))
  const [page, setPage] = useQueryState("page", parseAsInteger.withDefault(1).withOptions({ shallow: true }))
  const [category, setCategory] = useQueryState("category", parseAsString.withDefault("").withOptions({ shallow: true }))
  const [filterForm, setFilterForm] = useQueryState("form", parseAsString.withDefault("").withOptions({ shallow: true }))
  const [filterRoute, setFilterRoute] = useQueryState("route", parseAsString.withDefault("").withOptions({ shallow: true }))
  const [filterStatus, setFilterStatus] = useQueryState("status", parseAsString.withDefault("ALL").withOptions({ shallow: true }))
  const [newCategory, setNewCategory] = useState("")
  const [dialog, setDialog] = useState<"create" | "edit" | null>(null)
  const [selected, setSelected] = useState<MedicationDetail | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [form, setForm] = useState<FormState>(emptyForm)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const pageSize = 10
  const classes = useQuery({ queryKey: ["therapeutic-classes"], queryFn: () => api.get<{ items: TherapeuticClass[] }>("/therapeutic-classes") })
  const list = useQuery({ queryKey: ["admin-medications", search, page, category, filterForm, filterRoute, filterStatus], queryFn: () => api.get<{ items: Medication[]; total: number }>(`/medications?${new URLSearchParams({ search, page: String(page), limit: String(pageSize), status: filterStatus, ...(category ? { classId: category } : {}), ...(filterForm ? { form: filterForm } : {}), ...(filterRoute ? { route: filterRoute } : {}) })}`) })
  const pageCount = Math.max(1, Math.ceil((list.data?.total ?? 0) / pageSize))
  function update<K extends keyof FormState>(key: K, value: FormState[K]) { setForm((current) => ({ ...current, [key]: value })) }
  async function createCategory() {
    const name = newCategory.trim()
    if (!name) return
    try {
      const response = await api.post<{ item: TherapeuticClass }>("/therapeutic-classes", { name })
      await classes.refetch()
      setForm((current) => ({ ...current, therapeuticClassIds: [...new Set([...current.therapeuticClassIds, response.item.id])] }))
      setNewCategory("")
      toast.success("Catégorie ajoutée")
    } catch (e) { toast.error("Création impossible", { description: e instanceof Error ? e.message : "Réessayez." }) }
  }
  async function openEdit(item: Medication) {
    setError("")
    try {
      const response = await api.get<{ item: MedicationDetail }>(`/medications/${item.id}`)
      setSelected(response.item)
      const detail = response.item
      setForm({ ...emptyForm, brandName: detail.brandName, inn: detail.inn ?? "", externalCode: detail.externalCode ?? "", manufacturer: detail.manufacturer ?? "", country: detail.country ?? "", dosage: detail.dosage ?? "", form: detail.form ?? "", route: detail.route ?? "", concentration: detail.concentration ?? "", packaging: detail.packaging ?? "", excipients: detail.excipients ?? "", indications: detail.indications ?? "", information: detail.information ?? "", ingredientNames: detail.ingredients.map((ingredient) => ingredient.normalizedName).join(", "), therapeuticClassIds: detail.classes.map((item) => item.id) })
      setDialog("edit")
    } catch (e) { toast.error("Impossible de charger la fiche", { description: e instanceof Error ? e.message : "Réessayez." }) }
  }
  async function openDetails(item: Medication) {
    try { const response = await api.get<{ item: MedicationDetail }>(`/medications/${item.id}`); setSelected(response.item); setDetailOpen(true) }
    catch (e) { toast.error("Impossible de charger les détails", { description: e instanceof Error ? e.message : "Réessayez." }) }
  }
  async function resolveIngredients(names: string[]) {
    const response = await api.get<{ items: Ingredient[] }>("/active-ingredients")
    const existing = new Map(response.items.map((item) => [norm(item.normalizedName), item]))
    const ids: string[] = []
    for (const name of [...new Set(names)]) {
      const found = existing.get(norm(name))
      if (found) { ids.push(found.id); continue }
      const created = await api.post<{ item: Ingredient }>("/active-ingredients", { normalizedName: name })
      ids.push(created.item.id)
    }
    return ids
  }
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError("")
    try {
      let sourceId: string | undefined
      const hasSource = form.sourceName.trim().length > 0
      const safetyValues = { adverseEffects: splitLines(form.adverseEffects), contraindications: splitLines(form.contraindications), precautions: splitLines(form.precautions) }
      const hasSafety = safetyValues.adverseEffects.length + safetyValues.contraindications.length + safetyValues.precautions.length > 0
      if (hasSafety && !hasSource) throw new Error("Une source documentaire est requise si vous renseignez des données de sécurité.")
      if (hasSource) {
        const source = await api.post<{ item: { id: string } }>("/drug-information-sources", { name: form.sourceName, publisher: form.sourcePublisher || undefined, reference: form.sourceReference || undefined, license: form.sourceLicense || undefined, documentType: "LABEL_OR_REFERENCE" })
        sourceId = source.item.id
      }
      const ingredientIds = await resolveIngredients(form.ingredientNames.split(",").map((name) => name.trim()).filter(Boolean))
      const payload = { brandName: form.brandName, inn: form.inn || undefined, externalCode: form.externalCode || undefined, manufacturer: form.manufacturer || undefined, country: form.country || undefined, dosage: form.dosage || undefined, form: form.form || undefined, route: form.route || undefined, concentration: form.concentration || undefined, packaging: form.packaging || undefined, excipients: form.excipients || undefined, indications: form.indications || undefined, information: form.information || undefined, sourceId, ingredientIds, therapeuticClassIds: form.therapeuticClassIds, ...safetyValues }
      if (dialog === "edit" && selected) await api.put(`/medications/${selected.id}`, payload)
      else await api.post("/medications", payload)
      toast.success(dialog === "edit" ? "Médicament modifié" : "Médicament ajouté", { description: hasSafety ? "Les informations de sécurité ont le statut À vérifier." : undefined })
      setDialog(null); setSelected(null); setForm(emptyForm); await list.refetch()
    } catch (e) { setError(e instanceof Error ? e.message : "Enregistrement impossible.") }
    finally { setSaving(false) }
  }
  async function toggleArchive(item: Medication) {
    const archiving = item.status === "ACTIVE"
    if (archiving && !window.confirm(`Archiver « ${item.brandName} » ? Il ne pourra plus être prescrit ; les ordonnances existantes le conservent.`)) return
    try { await api.patch(`/medications/${item.id}/${archiving ? "archive" : "restore"}`, {}); toast.success(archiving ? "Médicament archivé" : "Médicament réactivé"); await list.refetch() }
    catch (e) { toast.error(archiving ? "Archivage impossible" : "Réactivation impossible", { description: e instanceof Error ? e.message : "Réessayez." }) }
  }
  async function remove(item: Medication) {
    if (!window.confirm(`Supprimer « ${item.brandName} » ? Cette action est définitive.`)) return
    try { await api.delete(`/medications/${item.id}`); toast.success("Médicament supprimé"); if (list.data?.items.length === 1 && page > 1) setPage(page - 1); else await list.refetch() }
    catch (e) { toast.error("Suppression impossible", { description: e instanceof Error ? e.message : "Réessayez." }) }
  }

  return <main className="space-y-6 px-4 py-6 md:px-8 lg:px-10">
    <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-sm font-medium text-teal-700 dark:text-teal-300">Administration de l’établissement</p><h1 className="mt-1 text-2xl font-extrabold tracking-tight md:text-3xl">Bibliothèque médicamenteuse</h1><p className="mt-2 max-w-3xl text-sm text-muted-foreground">Gérez les fiches du catalogue partagé. Les données de sécurité saisies avec une source restent en attente de vérification.</p></div><Button onClick={() => { setForm(emptyForm); setSelected(null); setError(""); setDialog("create") }}><Plus className="mr-2 size-4"/>Nouveau médicament</Button></header>
    <DemoCatalogBanner />
    <Card className="overflow-hidden rounded-xl border-border/60"><div className="space-y-3 border-b p-4"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="font-semibold">Médicaments enregistrés</h2><p className="text-xs text-muted-foreground">{list.data?.total ?? 0} fiche(s) correspondant aux filtres</p></div><div className="relative w-full sm:max-w-sm"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"/><Input className="pl-9" placeholder="Rechercher un médicament…" value={search} onChange={(e) => { void setSearch(e.target.value || null); void setPage(1) }}/></div></div><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4"><label className="grid gap-1 text-xs font-medium text-muted-foreground">Catégorie thérapeutique<select className="h-9 rounded-lg border bg-background px-2 text-sm text-foreground" value={category} onChange={(e) => { void setCategory(e.target.value || null); void setPage(1) }}><option value="">Toutes les catégories</option>{(classes.data?.items ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="grid gap-1 text-xs font-medium text-muted-foreground">Forme pharmaceutique<Input value={filterForm} onChange={(e) => { void setFilterForm(e.target.value || null); void setPage(1) }} placeholder="Toutes les formes" /></label><label className="grid gap-1 text-xs font-medium text-muted-foreground">Voie d’administration<Input value={filterRoute} onChange={(e) => { void setFilterRoute(e.target.value || null); void setPage(1) }} placeholder="Toutes les voies" /></label><label className="grid gap-1 text-xs font-medium text-muted-foreground">Statut<select className="h-9 rounded-lg border bg-background px-2 text-sm text-foreground" value={filterStatus} onChange={(e) => { void setFilterStatus(e.target.value); void setPage(1) }}><option value="ALL">Tous</option><option value="ACTIVE">Actif</option><option value="ARCHIVED">Archivé</option></select></label></div></div>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-muted/40 text-xs uppercase text-muted-foreground"><tr><th className="px-4 py-3">Nom commercial</th><th className="px-4 py-3">DCI</th><th className="px-4 py-3">Dosage</th><th className="px-4 py-3">Forme</th><th className="px-4 py-3">Catégories</th><th className="px-4 py-3">Statut</th><th className="px-4 py-3 text-right">Actions</th></tr></thead><tbody className="divide-y">
        {list.isLoading && Array.from({ length: 5 }, (_, i) => <tr key={i}><td colSpan={7} className="px-4 py-3"><Skeleton className="h-5 w-full"/></td></tr>)}
        {list.isError && <tr><td colSpan={7} className="p-8 text-center text-destructive">Impossible de charger les médicaments. Vérifiez vos droits et la connexion à l’API.</td></tr>}
        {!list.isLoading && !list.isError && (list.data?.items.length ?? 0) === 0 && <tr><td colSpan={7} className="p-12 text-center"><Pill className="mx-auto mb-3 size-8 text-muted-foreground/50"/><p className="font-medium">Aucun médicament trouvé</p><p className="mt-1 text-muted-foreground">Ajoutez une fiche ou modifiez votre recherche.</p></td></tr>}
        {list.data?.items.map((item) => <tr key={item.id} className="hover:bg-muted/30"><td className="px-4 py-3 font-semibold">{item.brandName}</td><td className="px-4 py-3">{item.inn || "—"}</td><td className="px-4 py-3">{item.dosage || "—"}</td><td className="px-4 py-3">{item.form || "—"}</td><td className="px-4 py-3">{item.therapeuticClasses?.length ? item.therapeuticClasses.join(", ") : "—"}</td><td className="px-4 py-3"><Badge variant={item.status === "ACTIVE" ? "secondary" : "outline"}>{item.status === "ACTIVE" ? "Actif" : "Archivé"}</Badge></td><td className="px-4 py-3"><div className="flex justify-end gap-1"><Button variant="ghost" size="icon" aria-label="Voir la fiche" title="Voir la fiche" onClick={() => void openDetails(item)}><Eye className="size-4"/></Button><Button variant="ghost" size="icon" aria-label="Modifier" title="Modifier" onClick={() => void openEdit(item)}><Pencil className="size-4"/></Button><Button variant="ghost" size="icon" aria-label={item.status === "ACTIVE" ? "Archiver" : "Réactiver"} title={item.status === "ACTIVE" ? "Archiver" : "Réactiver"} onClick={() => void toggleArchive(item)}>{item.status === "ACTIVE" ? <Archive className="size-4"/> : <ArchiveRestore className="size-4"/>}</Button>{canDelete && <Button variant="ghost" size="icon" aria-label="Supprimer" title="Supprimer" onClick={() => void remove(item)}><Trash2 className="size-4 text-destructive"/></Button>}</div></td></tr>)}
      </tbody></table></div>
      <div className="flex items-center justify-between border-t px-4 py-3 text-sm"><span className="text-muted-foreground">{list.data?.total ? `Page ${page} sur ${pageCount}` : "0 résultat"}</span><div className="flex gap-2"><Button variant="outline" size="icon" aria-label="Page précédente" disabled={page <= 1 || list.isLoading} onClick={() => void setPage(Math.max(1, page - 1))}><ChevronLeft/></Button><Button variant="outline" size="icon" aria-label="Page suivante" disabled={page >= pageCount || list.isLoading} onClick={() => void setPage(page + 1)}><ChevronRight/></Button></div></div>
    </Card>

    {dialog && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) setDialog(null) }}><section role="dialog" aria-modal="true" aria-labelledby="medication-form-title" className="max-h-[94vh] w-full max-w-5xl overflow-y-auto rounded-2xl border bg-background shadow-xl"><form onSubmit={(e) => void save(e)}><div className="sticky top-0 z-10 flex items-center justify-between border-b bg-background px-5 py-4"><div><h2 id="medication-form-title" className="text-lg font-bold">{dialog === "edit" ? "Modifier le médicament" : "Nouveau médicament"}</h2><p className="text-sm text-muted-foreground">Les champs sont facultatifs lorsqu’une information n’est pas disponible.</p></div><Button type="button" variant="ghost" size="icon" aria-label="Fermer" disabled={saving} onClick={() => setDialog(null)}><X/></Button></div>
      <div className="grid gap-6 p-5 md:grid-cols-2">
        <section className="space-y-4"><h3 className="border-b pb-2 font-semibold">Identification</h3><Field label="Nom commercial" required value={form.brandName} onChange={(v) => update("brandName", v)}/><Field label="Dénomination commune internationale (DCI)" value={form.inn} onChange={(v) => update("inn", v)}/><Field label="Code d’identification externe" value={form.externalCode} onChange={(v) => update("externalCode", v)}/><Field label="Laboratoire / fabricant" value={form.manufacturer} onChange={(v) => update("manufacturer", v)}/><Field label="Pays de commercialisation" value={form.country} onChange={(v) => update("country", v)}/></section>
        <section className="space-y-4"><h3 className="border-b pb-2 font-semibold">Composition et présentation</h3><Field label="Substances actives (séparées par des virgules)" value={form.ingredientNames} onChange={(v) => update("ingredientNames", v)} placeholder="Ex. substance A, substance B"/><p className="-mt-3 text-xs text-muted-foreground">Les nouveaux noms seront créés comme substances à vérifier. N’ajoutez que les substances figurant dans votre documentation.</p><Field label="Dosage" value={form.dosage} onChange={(v) => update("dosage", v)}/><Field label="Forme pharmaceutique" value={form.form} onChange={(v) => update("form", v)} placeholder="Comprimé, solution…"/><Field label="Voie d’administration" value={form.route} onChange={(v) => update("route", v)}/><Field label="Concentration" value={form.concentration} onChange={(v) => update("concentration", v)}/><Field label="Conditionnement" value={form.packaging} onChange={(v) => update("packaging", v)}/><Field label="Excipients importants" value={form.excipients} onChange={(v) => update("excipients", v)} multiline/><div className="space-y-2 border-t pt-3"><p className="text-sm font-medium">Classes thérapeutiques</p>{classes.isLoading ? <Skeleton className="h-8 w-full"/> : classes.data?.items.length ? <div className="grid gap-2 sm:grid-cols-2">{classes.data.items.map((item) => <label key={item.id} className="flex items-center gap-2 rounded-lg border p-2 text-sm"><input type="checkbox" checked={form.therapeuticClassIds.includes(item.id)} onChange={(e) => update("therapeuticClassIds", e.target.checked ? [...form.therapeuticClassIds, item.id] : form.therapeuticClassIds.filter((id) => id !== item.id))}/>{item.name}</label>)}</div> : <p className="text-xs text-muted-foreground">Aucune catégorie définie pour le moment.</p>}<div className="flex gap-2"><Input value={newCategory} onChange={(e) => setNewCategory(e.target.value)} placeholder="Nouvelle catégorie thérapeutique"/><Button type="button" variant="outline" disabled={!newCategory.trim()} onClick={() => void createCategory()}>Ajouter</Button></div></div></section>
        <section className="space-y-4"><h3 className="border-b pb-2 font-semibold">Informations thérapeutiques</h3><Field label="Indications documentées" value={form.indications} onChange={(v) => update("indications", v)} multiline/><Field label="Informations complémentaires" value={form.information} onChange={(v) => update("information", v)} multiline/></section>
        <section className="space-y-4"><h3 className="border-b pb-2 font-semibold">Informations de sécurité documentées</h3><p className="text-xs text-muted-foreground">Saisissez une information par ligne. La source est obligatoire pour enregistrer ces éléments ; ils resteront « À vérifier ».</p><Field label="Effets indésirables (un par ligne)" value={form.adverseEffects} onChange={(v) => update("adverseEffects", v)} multiline/><Field label="Contre-indications (une par ligne)" value={form.contraindications} onChange={(v) => update("contraindications", v)} multiline/><Field label="Précautions d’emploi (une par ligne)" value={form.precautions} onChange={(v) => update("precautions", v)} multiline/></section>
        <section className="space-y-4 md:col-span-2"><h3 className="border-b pb-2 font-semibold">Source documentaire</h3><div className="grid gap-4 md:grid-cols-2"><Field label="Nom du document / référentiel" value={form.sourceName} onChange={(v) => update("sourceName", v)} placeholder="Nom exact du document consulté"/><Field label="Organisme éditeur" value={form.sourcePublisher} onChange={(v) => update("sourcePublisher", v)}/><Field label="URL ou référence bibliographique" value={form.sourceReference} onChange={(v) => update("sourceReference", v)}/><Field label="Licence / conditions d’utilisation" value={form.sourceLicense} onChange={(v) => update("sourceLicense", v)}/></div><p className="text-xs text-muted-foreground">La source ajoutée et les informations sont enregistrées en attente de validation. Aucune information médicale n’est générée automatiquement.</p></section>
        {error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive md:col-span-2">{error}</p>}
      </div><div className="sticky bottom-0 flex justify-end gap-2 border-t bg-background p-4"><Button type="button" variant="outline" disabled={saving} onClick={() => setDialog(null)}>Annuler</Button><Button type="submit" disabled={saving || !form.brandName.trim()}>{saving && <Loader2 className="mr-2 size-4 animate-spin"/>}{dialog === "edit" ? "Enregistrer les modifications" : "Enregistrer le médicament"}</Button></div>
      </form></section></div>}

    {detailOpen && selected && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setDetailOpen(false) }}><section role="dialog" aria-modal="true" aria-labelledby="medication-detail-title" className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border bg-background shadow-xl"><div className="sticky top-0 flex items-center justify-between border-b bg-background p-5"><div><h2 id="medication-detail-title" className="text-xl font-bold">{selected.brandName}</h2><p className="text-sm text-muted-foreground">{selected.inn || "DCI non renseignée"}</p></div><Button variant="ghost" size="icon" aria-label="Fermer" onClick={() => setDetailOpen(false)}><X/></Button></div><div className="grid gap-5 p-5 sm:grid-cols-2">{([["Code externe", selected.externalCode], ["Fabricant", selected.manufacturer], ["Pays", selected.country], ["Dosage", selected.dosage], ["Forme", selected.form], ["Voie", selected.route], ["Concentration", selected.concentration], ["Conditionnement", selected.packaging], ["Excipients", selected.excipients], ["Indications documentées", selected.indications], ["Informations complémentaires", selected.information]] as const).map(([label, value]) => <div key={label}><p className="text-xs font-semibold uppercase text-muted-foreground">{label}</p><p className="mt-1 whitespace-pre-wrap text-sm">{value || "Information non disponible"}</p></div>)}<div className="sm:col-span-2"><p className="text-xs font-semibold uppercase text-muted-foreground">Substances actives</p><p className="mt-1 text-sm">{selected.ingredients.map((ingredient) => ingredient.normalizedName).join(", ") || "Aucune substance associée"}</p></div><div className="sm:col-span-2"><p className="text-xs font-semibold uppercase text-muted-foreground">Catégories thérapeutiques</p><p className="mt-1 text-sm">{selected.classes.map((item) => item.name).join(", ") || "Aucune catégorie associée"}</p></div>{([["Effets indésirables", selected.adverseEffects.map((item) => item.name)], ["Contre-indications", selected.contraindications.map((item) => item.description)], ["Précautions", selected.precautions.map((item) => item.description)]] as const).map(([label, values]) => <div key={label}><p className="text-xs font-semibold uppercase text-muted-foreground">{label}</p>{values.length ? <ul className="mt-1 list-inside list-disc text-sm">{values.map((value, i) => <li key={i}>{value} <Badge variant="outline" className="ml-1">À vérifier</Badge></li>)}</ul> : <p className="mt-1 text-sm text-muted-foreground">Information non disponible</p>}</div>)}</div><section className="border-t px-5 py-4"><p className="text-xs font-semibold uppercase text-muted-foreground">Sources documentaires</p>{selected.sources.length ? <ul className="mt-2 space-y-2 text-sm">{selected.sources.map((source) => <li key={source.id} className="rounded-lg border p-3"><p className="font-medium">{source.name} <Badge variant="outline" className="ml-1">{source.status === "VALIDATED" ? "Validée" : "À vérifier"}</Badge></p><p className="text-muted-foreground">{source.publisher || "Éditeur non renseigné"}{source.reference ? ` · ${source.reference}` : ""}</p></li>)}</ul> : <p className="mt-1 text-sm text-muted-foreground">Aucune source associée à cette fiche.</p>}</section><div className="flex justify-end gap-2 border-t p-4"><Button variant="outline" onClick={() => { setDetailOpen(false); void openEdit(selected) }}><Pencil className="mr-2 size-4"/>Modifier</Button><Button onClick={() => setDetailOpen(false)}>Fermer</Button></div></section></div>}
  </main>
}
