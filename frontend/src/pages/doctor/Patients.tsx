import * as React from "react"
import { ChevronLeft, ChevronRight, Loader2, Pencil, RefreshCw, Search, Trash2, UsersRound } from "lucide-react"
import { useState } from "react"
import { Link } from "react-router"
import { Copy, Send, UserPlus, UserRoundPlus } from "lucide-react"
import { RegisterPatientDialog } from "@/components/doctor/RegisterPatientDialog"
import { useCreatePatientInvitation, useDeletePatient, usePatients, useSendPatientAccess, useUpdatePatient, patientName } from "@/hooks/use-patients"
import { patientSchema, type Patient, type PatientInput } from "@/zod-schemas/patients"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { CareStatusBadge } from "@/components/medical-record/CareStatusCard"
import { CARE_STATUSES } from "@/hooks/use-care-status"
import { toast } from "sonner"

function PatientForm({ patient, busy, onSubmit, onCancel }: { patient: Patient; busy: boolean; onSubmit: (data: PatientInput) => void; onCancel: () => void }) {
  const form = useForm<PatientInput>({ resolver: zodResolver(patientSchema), defaultValues: { dateOfBirth: patient.dateOfBirth, placeOfBirth: patient.placeOfBirth, residence: patient.residence, phone: patient.phone, situation: patient.situation, profession: patient.profession, gender: patient.gender } })
  return <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
    <div className="grid gap-4 sm:grid-cols-2">
      {([ ["dateOfBirth", "Date de naissance"], ["placeOfBirth", "Lieu de naissance"], ["residence", "Résidence"], ["phone", "Téléphone"], ["profession", "Profession"] ] as const).map(([name, label]) => <div key={name} className="space-y-2"><Label htmlFor={`doctor-${name}`}>{label}</Label><Input id={`doctor-${name}`} type={name === "dateOfBirth" ? "date" : "text"} {...form.register(name)} />{form.formState.errors[name] && <p className="text-xs text-destructive">{form.formState.errors[name]?.message}</p>}</div>)}
      <div className="space-y-2"><Label>Genre</Label><Select value={form.watch("gender")} onValueChange={(value) => { if (value) form.setValue("gender", value as PatientInput["gender"], { shouldValidate: true }) }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="Masculin">Masculin</SelectItem><SelectItem value="Féminin">Féminin</SelectItem></SelectContent></Select></div>
      <div className="space-y-2 sm:col-span-2"><Label>Situation familiale</Label><Select value={form.watch("situation")} onValueChange={(value) => { if (value) form.setValue("situation", value as PatientInput["situation"], { shouldValidate: true }) }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{["Célibataire", "Marié(e)", "Divorcé(e)", "Veuf(ve)"].map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select></div>
    </div>
    <DialogFooter><Button type="button" variant="outline" onClick={onCancel}>Annuler</Button><Button type="submit" disabled={busy}>{busy && <Loader2 className="mr-2 size-4 animate-spin" />}Enregistrer</Button></DialogFooter>
  </form>
}

export default function DoctorPatients() {
  const invite = useCreatePatientInvitation()
  const [invitation, setInvitation] = useState<{ code: string; expiresAt: string } | null>(null)
  const [search, setSearch] = React.useState("")
  const [page, setPage] = React.useState(1)
  const [careStatus, setCareStatus] = React.useState("")
  const query = usePatients(page, 10, search, careStatus)
  const patients = query.data?.patients ?? []
  const remove = useDeletePatient()
  const sendAccess = useSendPatientAccess()
  const [registerOpen, setRegisterOpen] = useState(false)
  const [accessTarget, setAccessTarget] = useState<Patient | null>(null)
  const [accessEmail, setAccessEmail] = useState("")
  // Sans e-mail : on demande l'adresse ; invitation en attente : on la renvoie directement.
  const giveAccess = (patient: Patient) => {
    if (patient.appAccess === "NO_EMAIL") { setAccessEmail(""); setAccessTarget(patient); return }
    sendAccess.mutateAsync({ id: patient.id }).then((result) => toast.success("Invitation envoyée", { description: result.message }), (error) => toast.error("Envoi impossible", { description: error instanceof Error ? error.message : "Réessayez." }))
  }
  const [selected, setSelected] = useState<Patient | null>(null)
  const [editOpen, setEditOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const edit = useUpdatePatient(selected?.id ?? "pending")
  const submitEdit = async (data: PatientInput) => {
    if (!selected) return
    try { await edit.mutateAsync(data); toast.success("Profil patient modifié"); setEditOpen(false); setSelected(null) }
    catch (error) { toast.error("Impossible d’enregistrer les modifications", { description: error instanceof Error ? error.message : "Une erreur est survenue." }) }
  }
  const deletePatient = async () => {
    if (!selected) return
    try { await remove.mutateAsync(selected.id); toast.success("Profil patient supprimé"); setDeleteOpen(false); setSelected(null); if (patients.length === 1 && page > 1) setPage((value) => value - 1) }
    catch (error) { toast.error("Impossible de supprimer le profil patient", { description: error instanceof Error ? error.message : "Une erreur est survenue." }) }
  }
  const pagination = query.data?.pagination
  const totalPages = Math.max(pagination?.totalPages ?? 1, 1)

  return <main className="space-y-6 px-4 py-6 md:px-8 lg:px-10">
    <header className="flex flex-col justify-between gap-4 md:flex-row md:items-end"><div><p className="text-sm font-medium text-teal-700 dark:text-teal-300">Suivi médical</p><h1 className="mt-1 text-2xl font-extrabold tracking-tight md:text-3xl">Patients</h1><p className="mt-2 text-sm text-muted-foreground">Patients associés à votre suivi médical.</p></div><div className="flex flex-col gap-2 sm:flex-row"><div className="relative w-full md:max-w-sm"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1) }} placeholder="Nom, code MT-…, n° de dossier…" className="pl-9" /></div><select aria-label="Filtrer par statut de suivi" className="h-9 rounded-lg border bg-background px-2 text-sm" value={careStatus} onChange={(event) => { setCareStatus(event.target.value); setPage(1) }}><option value="">Tous les statuts</option>{CARE_STATUSES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select><Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}><RefreshCw className={`mr-2 size-4 ${query.isFetching ? "animate-spin" : ""}`} />Actualiser</Button><Button disabled={invite.isPending} onClick={() => void invite.mutateAsync().then((result) => setInvitation(result)).catch((error) => toast.error("Code non créé", { description: error instanceof Error ? error.message : "Réessayez." }))}><UserPlus className="mr-2 size-4" />{invite.isPending ? <>Création du code<span aria-hidden="true" className="ml-1 inline-flex gap-1"><span className="size-1 rounded-full bg-current motion-safe:animate-pulse" /><span className="size-1 rounded-full bg-current motion-safe:animate-pulse [animation-delay:150ms]" /><span className="size-1 rounded-full bg-current motion-safe:animate-pulse [animation-delay:300ms]" /></span></> : "Inviter un patient"}</Button><Button variant="outline" onClick={() => setRegisterOpen(true)}><UserRoundPlus className="mr-2 size-4" />Enregistrer un patient</Button></div></header>
    <Card className="overflow-hidden rounded-xl border-border/60"><div className="border-b p-4"><h2 className="font-semibold">Liste des patients</h2><p className="text-xs text-muted-foreground">Recherche par nom, e-mail, téléphone ou résidence.</p></div><div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead className="pl-5">Patient</TableHead><TableHead>Téléphone</TableHead><TableHead>Résidence</TableHead><TableHead>Naissance</TableHead><TableHead>Inscription</TableHead><TableHead>Application</TableHead><TableHead className="pr-5 text-right">Actions</TableHead></TableRow></TableHeader><TableBody>
      {query.isLoading ? Array.from({ length: 5 }).map((_, i) => <TableRow key={i}>{Array.from({ length: 7 }).map((__, j) => <TableCell key={j}><Skeleton className="h-4 w-28" /></TableCell>)}</TableRow>) : query.isError ? <TableRow><TableCell colSpan={7} className="h-32 text-center text-destructive">Impossible de charger les patients.</TableCell></TableRow> : patients.length === 0 ? <TableRow><TableCell colSpan={7} className="h-40 text-center"><UsersRound className="mx-auto mb-2 size-8 text-muted-foreground/50" /><p className="font-medium">Aucun patient trouvé</p><p className="mt-1 text-sm text-muted-foreground">Essayez de modifier votre recherche.</p></TableCell></TableRow> : patients.map((patient) => <TableRow key={patient.id}><TableCell className="pl-5"><Link to={`/medecin/patients/${patient.id}/dossier`} state={{ patient }} className="block rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><p className="font-semibold text-teal-800 hover:underline dark:text-teal-300">{patientName(patient)}</p><p className="text-xs text-muted-foreground"><span className="font-mono">{patient.code}</span>{patient.fileNumber ? ` · ${patient.fileNumber}` : ""} · {patient.user?.email ?? "Sans e-mail"}</p>{(patient.careStatus && patient.careStatus !== "ACTIVE") || patient.ltfuSuggestion ? <div className="mt-1 flex flex-wrap gap-1">{patient.careStatus !== "ACTIVE" && <CareStatusBadge status={patient.careStatus} />}{patient.ltfuSuggestion && <Badge variant="outline" className="border-amber-300 text-amber-800 dark:text-amber-200">Perdu de vue ? ({patient.ltfuSuggestion.days} j)</Badge>}</div> : null}</Link></TableCell><TableCell>{patient.phone || "—"}</TableCell><TableCell>{patient.residence || "—"}</TableCell><TableCell>{patient.dateOfBirth || "—"}</TableCell><TableCell><Badge variant="secondary">{patient.created_at ? new Intl.DateTimeFormat("fr-FR").format(new Date(patient.created_at)) : "—"}</Badge></TableCell><TableCell><AccessBadge access={patient.appAccess} /></TableCell><TableCell className="pr-5"><div className="flex justify-end gap-1">{patient.appAccess && patient.appAccess !== "ACTIVE" && <Button variant="ghost" size="icon" disabled={sendAccess.isPending} title={patient.appAccess === "NO_EMAIL" ? "Donner accès à l’application" : "Renvoyer l’invitation"} aria-label={`${patient.appAccess === "NO_EMAIL" ? "Donner accès à l’application" : "Renvoyer l’invitation"} à ${patientName(patient)}`} onClick={() => giveAccess(patient)}><Send className="size-4" /></Button>}<Button variant="ghost" size="icon" aria-label={`Modifier ${patientName(patient)}`} onClick={() => { setSelected(patient); setEditOpen(true) }}><Pencil className="size-4" /></Button><Button variant="ghost" size="icon" aria-label={`Supprimer ${patientName(patient)}`} onClick={() => { setSelected(patient); setDeleteOpen(true) }}><Trash2 className="size-4 text-destructive" /></Button></div></TableCell></TableRow>)}
    </TableBody></Table></div><div className="flex items-center justify-between border-t px-4 py-3 text-sm"><span className="text-muted-foreground">{pagination?.totalItems ?? 0} patient(s)</span><div className="flex items-center gap-2"><span>Page {page} sur {totalPages}</span><Button variant="outline" size="icon" className="size-8" aria-label="Page précédente" disabled={page <= 1 || query.isLoading} onClick={() => setPage((value) => value - 1)}><ChevronLeft /></Button><Button variant="outline" size="icon" className="size-8" aria-label="Page suivante" disabled={page >= totalPages || query.isLoading} onClick={() => setPage((value) => value + 1)}><ChevronRight /></Button></div></div></Card>
    <Dialog open={invitation !== null} onOpenChange={(open) => { if (!open) setInvitation(null) }}><DialogContent><DialogHeader><DialogTitle>Code d’association du patient</DialogTitle><DialogDescription>Communiquez ce code au patient. Il expire dans 7 jours et ne peut être utilisé qu’une fois.</DialogDescription></DialogHeader>{invitation && <div className="flex items-center gap-2"><code className="flex-1 rounded-lg border bg-muted px-4 py-3 text-center text-xl font-bold tracking-[0.2em]">{invitation.code}</code><Button variant="outline" size="icon" aria-label="Copier le code" onClick={() => { void navigator.clipboard.writeText(invitation.code); toast.success("Code copié") }}><Copy className="size-4" /></Button></div>}</DialogContent></Dialog>
    <Dialog open={editOpen} onOpenChange={(open) => { if (!open) { setEditOpen(false); setSelected(null) } }}><DialogContent className="sm:max-w-xl"><DialogHeader><DialogTitle>Modifier le profil patient</DialogTitle><DialogDescription>Les coordonnées du compte (nom et e-mail) sont gérées séparément.</DialogDescription></DialogHeader>{selected && <PatientForm key={selected.id} patient={selected} busy={edit.isPending} onSubmit={(data) => void submitEdit(data)} onCancel={() => { setEditOpen(false); setSelected(null) }} />}</DialogContent></Dialog>
    <AlertDialog open={deleteOpen} onOpenChange={(open) => { if (!open) { setDeleteOpen(false); setSelected(null) } }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Supprimer ce profil patient ?</AlertDialogTitle><AlertDialogDescription>Le profil de {selected ? patientName(selected) : "ce patient"} sera supprimé. Son compte utilisateur ne sera pas supprimé.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Annuler</AlertDialogCancel><AlertDialogAction disabled={remove.isPending} onClick={(event) => { event.preventDefault(); void deletePatient() }}>{remove.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}Supprimer</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    <RegisterPatientDialog open={registerOpen} onOpenChange={setRegisterOpen} />
    <Dialog open={accessTarget !== null} onOpenChange={(open) => { if (!open) setAccessTarget(null) }}><DialogContent><DialogHeader><DialogTitle>Donner accès à l’application</DialogTitle><DialogDescription>{accessTarget ? patientName(accessTarget) : "Ce patient"} n’a pas d’adresse e-mail. Saisissez-la : il recevra une invitation pour choisir son mot de passe.</DialogDescription></DialogHeader><form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (!accessTarget) return; sendAccess.mutateAsync({ id: accessTarget.id, email: accessEmail.trim() }).then((result) => { toast.success("Invitation envoyée", { description: result.message }); setAccessTarget(null) }, (error) => toast.error("Envoi impossible", { description: error instanceof Error ? error.message : "Réessayez." })) }}><Input type="email" required value={accessEmail} onChange={(event) => setAccessEmail(event.target.value)} placeholder="adresse@exemple.org" aria-label="E-mail du patient" /><DialogFooter><Button type="button" variant="outline" onClick={() => setAccessTarget(null)}>Annuler</Button><Button type="submit" disabled={sendAccess.isPending || !accessEmail.trim()}>{sendAccess.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}Envoyer l’invitation</Button></DialogFooter></form></DialogContent></Dialog>
  </main>
}

function AccessBadge({ access }: { access?: Patient["appAccess"] }) {
  if (access === "ACTIVE") return <Badge variant="secondary">Active</Badge>
  if (access === "INVITED") return <Badge variant="outline">Invitation envoyée</Badge>
  if (access === "NO_EMAIL") return <Badge variant="outline" className="text-muted-foreground">Sans accès</Badge>
  return <span className="text-muted-foreground">—</span>
}
