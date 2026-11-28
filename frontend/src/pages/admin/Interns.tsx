import * as React from "react"
import { ChevronLeft, ChevronRight, GraduationCap, Loader2, LogOut, Mail, Pencil, Search, UserPlus } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useCreateIntern, useDeactivateIntern, useInterns, useResendInternInvitation, useUpdateIntern, type Intern, type InternStatus } from "@/hooks/use-interns"

const statusLabels: Record<InternStatus, string> = { active: "Actif", inactive: "Stage terminé", suspended: "Suspendu" }
const errorText = (error: unknown) => error instanceof Error ? error.message : "Une erreur est survenue."

export default function Interns() {
  const [page, setPage] = React.useState(1)
  const [search, setSearch] = React.useState("")
  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [name, setName] = React.useState("")
  const [email, setEmail] = React.useState("")
  const [editing, setEditing] = React.useState<Intern | null>(null)
  const [trainingLevel, setTrainingLevel] = React.useState("")
  const [department, setDepartment] = React.useState("")
  const [phone, setPhone] = React.useState("")
  const [status, setStatus] = React.useState<InternStatus>("active")

  const query = useInterns(page, 10, search)
  const createIntern = useCreateIntern()
  const updateIntern = useUpdateIntern()
  const deactivateIntern = useDeactivateIntern()
  const resendInvitation = useResendInternInvitation()
  const interns = query.data?.interns ?? []
  const total = query.data?.pagination.totalItems ?? interns.length
  const totalPages = Math.max(query.data?.pagination.totalPages ?? 1, 1)
  const saving = createIntern.isPending || updateIntern.isPending

  const resetForm = () => {
    setDialogOpen(false); setName(""); setEmail(""); setEditing(null)
    setTrainingLevel(""); setDepartment(""); setPhone(""); setStatus("active")
  }

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const profile = { trainingLevel, department, phone: phone.trim() || undefined, status }
    try {
      if (editing) {
        await updateIntern.mutateAsync({ id: editing.id, ...profile })
        toast.success("Profil stagiaire modifié")
      } else {
        const result = await createIntern.mutateAsync({ name: name.trim(), email: email.trim().toLowerCase(), ...profile })
        if (result.accountCreated && !result.invitationSent) toast.warning("Stagiaire créé", { description: result.message })
        else toast.success("Stagiaire créé", { description: result.message })
      }
      resetForm()
    } catch (error) {
      toast.error("Enregistrement impossible", { description: errorText(error) })
    }
  }

  const edit = (item: Intern) => {
    setEditing(item); setTrainingLevel(item.trainingLevel); setDepartment(item.department)
    setPhone(item.phone ?? ""); setStatus(item.status); setDialogOpen(true)
  }

  const resend = async (item: Intern) => {
    try { const result = await resendInvitation.mutateAsync(item.id); toast.success(result.message) }
    catch (error) { toast.error("Invitation non envoyée", { description: errorText(error) }) }
  }

  const endInternship = async (item: Intern) => {
    if (!window.confirm(`Clôturer le stage de ${item.user.name} ? Ses ${item.activePatients} affectation(s) en cours seront terminées et il n'aura plus accès à aucun patient. L'historique est conservé.`)) return
    try { await deactivateIntern.mutateAsync(item.id); toast.success("Stage clôturé") }
    catch (error) { toast.error("Action impossible", { description: errorText(error) }) }
  }

  return <div className="w-full animate-in space-y-6 px-4 py-6 fade-in duration-300 md:px-8 lg:px-10">
    <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight md:text-3xl">Stagiaires</h1>
        <p className="mt-1 text-sm text-muted-foreground">Internes et stagiaires de {query.data?.etablissement?.name ?? "mon établissement"}. Ils ne voient que les patients que les médecins leur affectent.</p>
      </div>
      <Button onClick={() => setDialogOpen(true)} className="self-start"><UserPlus className="mr-2 size-4" />Ajouter un stagiaire</Button>
    </div>

    <Card className="max-w-xs border-border/50"><CardContent className="flex items-center gap-3 p-3.5"><span className="flex size-9 items-center justify-center rounded-lg bg-teal-500/10 text-teal-700 dark:text-teal-300"><GraduationCap className="size-4" /></span><div><p className="text-xs text-muted-foreground">Stagiaires de l’établissement</p><p className="text-xl font-bold">{query.isLoading ? "—" : total}</p></div></CardContent></Card>

    <Card className="overflow-hidden rounded-xl border-border/60">
      <div className="flex flex-col gap-3 border-b p-4 sm:flex-row sm:items-center sm:justify-between">
        <div><h2 className="font-semibold">Liste des stagiaires</h2><p className="text-xs text-muted-foreground">Rechercher par nom, e-mail, niveau ou service.</p></div>
        <div className="relative w-full sm:max-w-sm"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1) }} placeholder="Rechercher un stagiaire…" className="pl-9" /></div>
      </div>
      {query.isError
        ? <div className="p-10 text-center"><p className="font-medium">Impossible de charger les stagiaires</p><p className="mt-1 text-sm text-muted-foreground">{errorText(query.error)}</p><Button variant="outline" className="mt-4" onClick={() => void query.refetch()}>Réessayer</Button></div>
        : <div className="overflow-x-auto"><Table>
          <TableHeader><TableRow><TableHead className="pl-5">Stagiaire</TableHead><TableHead>Niveau</TableHead><TableHead>Service</TableHead><TableHead>Patients affectés</TableHead><TableHead>Statut</TableHead><TableHead className="pr-6 text-right">Actions</TableHead></TableRow></TableHeader>
          <TableBody>
            {query.isLoading
              ? Array.from({ length: 4 }).map((_, row) => <TableRow key={row}>{Array.from({ length: 6 }).map((__, cell) => <TableCell key={cell}><Skeleton className="h-4 w-24" /></TableCell>)}</TableRow>)
              : interns.length === 0
                ? <TableRow><TableCell colSpan={6} className="h-36 text-center"><GraduationCap className="mx-auto mb-2 size-8 text-muted-foreground/50" /><p className="font-medium">Aucun stagiaire</p><p className="mt-1 text-sm text-muted-foreground">{search ? "Essayez un autre filtre." : "Ajoutez le premier stagiaire de votre établissement."}</p></TableCell></TableRow>
                : interns.map((item) => <TableRow key={item.id}>
                  <TableCell className="pl-5"><p className="font-semibold">{item.user.name}</p><p className="text-xs text-muted-foreground">{item.user.email}</p></TableCell>
                  <TableCell><Badge variant="secondary" className="font-normal">{item.trainingLevel}</Badge></TableCell>
                  <TableCell className="text-sm">{item.department}</TableCell>
                  <TableCell className="text-sm">{item.activePatients}</TableCell>
                  <TableCell><Badge variant={item.status === "active" ? "secondary" : "outline"}>{statusLabels[item.status]}</Badge></TableCell>
                  <TableCell className="pr-6 text-right"><div className="flex items-center justify-end gap-1">
                    <Button variant="ghost" size="icon" className="size-8" title="Modifier" aria-label={`Modifier ${item.user.name}`} onClick={() => edit(item)}><Pencil className="size-4" /></Button>
                    {item.status !== "inactive" && <Button variant="ghost" size="icon" className="size-8" title="Renvoyer l’invitation" aria-label={`Renvoyer l’invitation à ${item.user.name}`} disabled={resendInvitation.isPending} onClick={() => void resend(item)}><Mail className="size-4" /></Button>}
                    {item.status !== "inactive" && <Button variant="ghost" size="icon" className="size-8 text-rose-600" title="Clôturer le stage" aria-label={`Clôturer le stage de ${item.user.name}`} disabled={deactivateIntern.isPending} onClick={() => void endInternship(item)}><LogOut className="size-4" /></Button>}
                  </div></TableCell>
                </TableRow>)}
          </TableBody>
        </Table></div>}
      <div className="flex items-center justify-between border-t px-4 py-3 text-sm"><span className="text-muted-foreground">{total} stagiaire{total > 1 ? "s" : ""}</span><div className="flex items-center gap-2"><span>Page {page} sur {totalPages}</span><Button variant="outline" size="icon" className="size-8" aria-label="Page précédente" disabled={page <= 1 || query.isLoading} onClick={() => setPage((value) => value - 1)}><ChevronLeft /></Button><Button variant="outline" size="icon" className="size-8" aria-label="Page suivante" disabled={page >= totalPages || query.isLoading} onClick={() => setPage((value) => value + 1)}><ChevronRight /></Button></div></div>
    </Card>

    <Dialog open={dialogOpen} onOpenChange={(open) => { if (!open) resetForm(); else setDialogOpen(true) }}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{editing ? "Modifier le stagiaire" : "Ajouter un stagiaire"}</DialogTitle>
          <DialogDescription>{editing ? `Modifiez le profil de ${editing.user.name}.` : "Créez le compte du stagiaire. Il est rattaché à votre établissement."}</DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} className="space-y-4">
          {!editing && <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2"><Label htmlFor="intern-name">Nom complet</Label><Input id="intern-name" autoComplete="off" minLength={2} maxLength={255} value={name} onChange={(event) => setName(event.target.value)} placeholder="Awa Diallo" required /></div>
            <div className="space-y-2"><Label htmlFor="intern-email">E-mail professionnel</Label><Input id="intern-email" type="email" autoComplete="off" maxLength={255} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="awa.diallo@hopital.org" required /></div>
            <p className="text-xs text-muted-foreground sm:col-span-2">Le compte est créé sans mot de passe. Le stagiaire reçoit un e-mail d’invitation pour choisir le sien et activer son compte.</p>
          </div>}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2"><Label htmlFor="intern-level">Niveau de formation</Label><Input id="intern-level" minLength={2} maxLength={100} value={trainingLevel} onChange={(event) => setTrainingLevel(event.target.value)} placeholder="Interne 2e année" required /></div>
            <div className="space-y-2"><Label htmlFor="intern-department">Service</Label><Input id="intern-department" minLength={2} maxLength={100} value={department} onChange={(event) => setDepartment(event.target.value)} placeholder="Médecine interne" required /></div>
            <div className="space-y-2"><Label htmlFor="intern-phone">Téléphone <span className="text-muted-foreground">(facultatif)</span></Label><Input id="intern-phone" type="tel" minLength={8} maxLength={20} value={phone} onChange={(event) => setPhone(event.target.value)} /></div>
            <div className="space-y-2"><Label htmlFor="intern-status">Statut</Label><select id="intern-status" className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" value={status} onChange={(event) => setStatus(event.target.value as InternStatus)}><option value="active">Actif</option><option value="suspended">Suspendu</option><option value="inactive">Stage terminé</option></select></div>
          </div>
          <DialogFooter><Button type="button" variant="outline" onClick={resetForm}>Annuler</Button><Button type="submit" disabled={saving}>{saving && <Loader2 className="mr-2 size-4 animate-spin" />}{editing ? "Enregistrer" : "Créer le stagiaire"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </div>
}
