import * as React from "react"
import { Brain, ChevronLeft, ChevronRight, Loader2, Mail, Pencil, Search, UserMinus, UserPlus } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useDeactivatePsychologist, usePsychologists, useResendPsychologistInvitation, useSavePsychologist, type Psychologist, type PsychologistStatus } from "@/hooks/use-psychologists"

const errorText = (error: unknown) => error instanceof Error ? error.message : "Une erreur est survenue."
const emptyForm = { name: "", email: "", title: "", department: "", phone: "", status: "active" as PsychologistStatus }

/** Psychologues de l'établissement (P2.3) : même fonctionnement que les stagiaires (compte créé sans mot de passe + invitation). */
export default function Psychologists() {
  const [page, setPage] = React.useState(1)
  const [search, setSearch] = React.useState("")
  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [editing, setEditing] = React.useState<Psychologist | null>(null)
  const [form, setForm] = React.useState(emptyForm)
  const query = usePsychologists(page, 10, search)
  const save = useSavePsychologist()
  const resend = useResendPsychologistInvitation()
  const deactivate = useDeactivatePsychologist()
  const items = query.data?.psychologists ?? []
  const total = query.data?.pagination.totalItems ?? items.length
  const totalPages = Math.max(query.data?.pagination.totalPages ?? 1, 1)
  const set = (key: keyof typeof emptyForm, value: string) => setForm((current) => ({ ...current, [key]: value }))

  const close = () => { setDialogOpen(false); setEditing(null); setForm(emptyForm) }
  const openEdit = (item: Psychologist) => { setEditing(item); setForm({ ...emptyForm, title: item.title, department: item.department ?? "", phone: item.phone ?? "", status: item.status }); setDialogOpen(true) }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    const profile = { title: form.title.trim(), department: form.department.trim() || undefined, phone: form.phone.trim() || undefined, status: form.status }
    try {
      const result = editing ? await save.mutateAsync({ id: editing.id, ...profile }) : await save.mutateAsync({ name: form.name.trim(), email: form.email.trim().toLowerCase(), ...profile })
      toast.success(editing ? "Profil modifié" : "Psychologue créé", { description: result.message })
      close()
    } catch (error) { toast.error("Enregistrement impossible", { description: errorText(error) }) }
  }

  async function remove(item: Psychologist) {
    if (!window.confirm(`Désactiver ${item.user.name} ? ${item.linkedPatients} patient(s) seront déliés et il n'aura plus accès à aucun dossier. Ses notes sont conservées.`)) return
    try { const result = await deactivate.mutateAsync(item.id); toast.success(result.message) }
    catch (error) { toast.error("Action impossible", { description: errorText(error) }) }
  }

  return <div className="w-full animate-in space-y-6 px-4 py-6 fade-in duration-300 md:px-8 lg:px-10">
    <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight md:text-3xl">Psychologues</h1>
        <p className="mt-1 text-sm text-muted-foreground">Ils ne voient que les patients que leur médecin traitant leur relie : dossier en lecture seule, suivi psychologique en écriture.</p>
      </div>
      <Button onClick={() => setDialogOpen(true)} className="self-start"><UserPlus className="mr-2 size-4" />Ajouter un psychologue</Button>
    </div>

    <Card className="overflow-hidden rounded-xl border-border/60">
      <div className="flex flex-col gap-3 border-b p-4 sm:flex-row sm:items-center sm:justify-between">
        <div><h2 className="font-semibold">Liste des psychologues</h2><p className="text-xs text-muted-foreground">Rechercher par nom, e-mail ou fonction.</p></div>
        <div className="relative w-full sm:max-w-sm"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1) }} placeholder="Rechercher un psychologue…" className="pl-9" /></div>
      </div>
      {query.isError
        ? <div className="p-10 text-center"><p className="font-medium">Impossible de charger les psychologues</p><p className="mt-1 text-sm text-muted-foreground">{errorText(query.error)}</p><Button variant="outline" className="mt-4" onClick={() => void query.refetch()}>Réessayer</Button></div>
        : <div className="overflow-x-auto"><Table>
          <TableHeader><TableRow><TableHead className="pl-5">Psychologue</TableHead><TableHead>Fonction</TableHead><TableHead>Service</TableHead><TableHead>Patients reliés</TableHead><TableHead>Statut</TableHead><TableHead className="pr-6 text-right">Actions</TableHead></TableRow></TableHeader>
          <TableBody>
            {query.isLoading
              ? Array.from({ length: 3 }).map((_, row) => <TableRow key={row}>{Array.from({ length: 6 }).map((__, cell) => <TableCell key={cell}><Skeleton className="h-4 w-24" /></TableCell>)}</TableRow>)
              : items.length === 0
                ? <TableRow><TableCell colSpan={6} className="h-36 text-center"><Brain className="mx-auto mb-2 size-8 text-muted-foreground/50" /><p className="font-medium">Aucun psychologue</p><p className="mt-1 text-sm text-muted-foreground">{search ? "Essayez un autre filtre." : "Ajoutez le premier psychologue de votre établissement."}</p></TableCell></TableRow>
                : items.map((item) => <TableRow key={item.id}>
                  <TableCell className="pl-5"><p className="font-semibold">{item.user.name}</p><p className="text-xs text-muted-foreground">{item.user.email}</p></TableCell>
                  <TableCell><Badge variant="secondary" className="font-normal">{item.title}</Badge></TableCell>
                  <TableCell className="text-sm">{item.department || "—"}</TableCell>
                  <TableCell className="text-sm">{item.linkedPatients}</TableCell>
                  <TableCell><Badge variant={item.status === "active" ? "secondary" : "outline"}>{item.status === "active" ? "Actif" : "Inactif"}</Badge></TableCell>
                  <TableCell className="pr-6 text-right"><div className="flex items-center justify-end gap-1">
                    <Button variant="ghost" size="icon" className="size-8" title="Modifier" aria-label={`Modifier ${item.user.name}`} onClick={() => openEdit(item)}><Pencil className="size-4" /></Button>
                    {item.status === "active" && <Button variant="ghost" size="icon" className="size-8" title="Renvoyer l’invitation" aria-label={`Renvoyer l’invitation à ${item.user.name}`} disabled={resend.isPending} onClick={() => void resend.mutateAsync(item.id).then((result) => toast.success(result.message), (error) => toast.error("Invitation non envoyée", { description: errorText(error) }))}><Mail className="size-4" /></Button>}
                    {item.status === "active" && <Button variant="ghost" size="icon" className="size-8 text-rose-600" title="Désactiver" aria-label={`Désactiver ${item.user.name}`} disabled={deactivate.isPending} onClick={() => void remove(item)}><UserMinus className="size-4" /></Button>}
                  </div></TableCell>
                </TableRow>)}
          </TableBody>
        </Table></div>}
      <div className="flex items-center justify-between border-t px-4 py-3 text-sm"><span className="text-muted-foreground">{total} psychologue{total > 1 ? "s" : ""}</span><div className="flex items-center gap-2"><span>Page {page} sur {totalPages}</span><Button variant="outline" size="icon" className="size-8" aria-label="Page précédente" disabled={page <= 1 || query.isLoading} onClick={() => setPage((value) => value - 1)}><ChevronLeft /></Button><Button variant="outline" size="icon" className="size-8" aria-label="Page suivante" disabled={page >= totalPages || query.isLoading} onClick={() => setPage((value) => value + 1)}><ChevronRight /></Button></div></div>
    </Card>

    <Dialog open={dialogOpen} onOpenChange={(open) => { if (!open) close(); else setDialogOpen(true) }}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader><DialogTitle>{editing ? "Modifier le psychologue" : "Ajouter un psychologue"}</DialogTitle><DialogDescription>{editing ? `Profil de ${editing.user.name}.` : "Le compte est créé sans mot de passe ; une invitation est envoyée pour l’activer."}</DialogDescription></DialogHeader>
        <form onSubmit={(event) => void submit(event)} className="grid gap-4 sm:grid-cols-2">
          {!editing && <>
            <div className="space-y-2"><Label htmlFor="psy-name">Nom complet</Label><Input id="psy-name" minLength={2} maxLength={255} value={form.name} onChange={(event) => set("name", event.target.value)} required /></div>
            <div className="space-y-2"><Label htmlFor="psy-email">E-mail professionnel</Label><Input id="psy-email" type="email" maxLength={255} value={form.email} onChange={(event) => set("email", event.target.value)} required /></div>
          </>}
          <div className="space-y-2"><Label htmlFor="psy-title">Fonction</Label><Input id="psy-title" minLength={2} maxLength={100} value={form.title} onChange={(event) => set("title", event.target.value)} placeholder="Psychologue clinicien" required /></div>
          <div className="space-y-2"><Label htmlFor="psy-dept">Service <span className="text-muted-foreground">(facultatif)</span></Label><Input id="psy-dept" maxLength={100} value={form.department} onChange={(event) => set("department", event.target.value)} /></div>
          <div className="space-y-2"><Label htmlFor="psy-phone">Téléphone <span className="text-muted-foreground">(facultatif)</span></Label><Input id="psy-phone" type="tel" minLength={8} maxLength={20} value={form.phone} onChange={(event) => set("phone", event.target.value)} /></div>
          <div className="space-y-2"><Label htmlFor="psy-status">Statut</Label><select id="psy-status" className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" value={form.status} onChange={(event) => set("status", event.target.value)}><option value="active">Actif</option><option value="inactive">Inactif</option></select></div>
          <DialogFooter className="sm:col-span-2"><Button type="button" variant="outline" onClick={close}>Annuler</Button><Button type="submit" disabled={save.isPending}>{save.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}{editing ? "Enregistrer" : "Créer le psychologue"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </div>
}
