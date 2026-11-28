import * as React from "react"
import { GraduationCap, Loader2, Mail, Search, UserMinus, UserPlus, UsersRound } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { patientName, usePatients } from "@/hooks/use-patients"
import { lookupInternByEmail, useAssignPatientsToIntern, useInternAssignments, useMyInterns, useUnassignPatientsFromIntern, type AvailableIntern } from "@/hooks/use-interns"

const errorText = (error: unknown) => error instanceof Error ? error.message : "Réessayez."
const dateLabel = (value: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(value))
const toggle = (set: Set<string>, id: string) => { const next = new Set(set); if (next.has(id)) next.delete(id); else next.add(id); return next }

/** Médecin : choisir un stagiaire, puis lui confier ou retirer plusieurs patients à la fois (F05). */
export default function DoctorInterns() {
  const interns = useMyInterns()
  const [selected, setSelected] = React.useState<AvailableIntern | null>(null)
  const [email, setEmail] = React.useState("")
  const [searching, setSearching] = React.useState(false)
  const list = interns.data?.interns ?? []

  // Les stagiaires de l'établissement ne sont pas listés : on retrouve un stagiaire par son adresse e-mail exacte.
  const find = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSearching(true)
    try { const { intern } = await lookupInternByEmail(email); setSelected(intern); setEmail("") }
    catch (error) { toast.error("Stagiaire introuvable", { description: errorText(error) }) }
    finally { setSearching(false) }
  }

  return <main className="space-y-6 px-4 py-6 md:px-8 lg:px-10">
    <header>
      <p className="text-sm font-medium text-teal-700 dark:text-teal-300">Suivi médical</p>
      <h1 className="mt-1 text-2xl font-extrabold tracking-tight md:text-3xl">Stagiaires</h1>
      <p className="mt-2 text-sm text-muted-foreground">Saisissez l’adresse e-mail d’un stagiaire, puis cochez les patients à lui confier. Il consultera leur dossier en lecture seule.</p>
    </header>

    <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
      <div className="space-y-5">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base"><Mail className="size-4" />Trouver un stagiaire</CardTitle></CardHeader>
          <CardContent className="p-3 pt-0">
            <form className="space-y-2" onSubmit={(event) => void find(event)}>
              <Input type="email" aria-label="E-mail du stagiaire" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="awa.diallo@hopital.org" required />
              <Button type="submit" className="w-full" disabled={!email.trim() || searching}>{searching ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Search className="mr-2 size-4" />}Rechercher</Button>
              <p className="text-xs text-muted-foreground">Adresse complète exacte. Seuls les stagiaires actifs de votre établissement peuvent être trouvés.</p>
            </form>
          </CardContent>
        </Card>

        <Card className="h-fit">
          <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base"><GraduationCap className="size-4" />Mes stagiaires</CardTitle></CardHeader>
          <CardContent className="space-y-1.5 p-3 pt-0">
            {interns.isLoading ? <Skeleton className="h-16 w-full" />
              : interns.isError ? <p className="p-2 text-sm text-destructive">{errorText(interns.error)}</p>
                : list.length === 0 ? <p className="p-2 text-sm text-muted-foreground">Vous n’avez encore confié aucun patient à un stagiaire.</p>
                  : list.map((item) => <button key={item.id} type="button" aria-pressed={item.id === selected?.id} onClick={() => setSelected(item)}
                    className={`w-full rounded-lg border p-3 text-left transition-colors ${item.id === selected?.id ? "border-primary bg-primary/5" : "hover:bg-muted"}`}>
                    <div className="flex items-center justify-between gap-2"><span className="font-medium">{item.name}</span><Badge variant="secondary">{item.myActivePatients} patient{item.myActivePatients > 1 ? "s" : ""}</Badge></div>
                    <p className="text-xs text-muted-foreground">{item.trainingLevel} · {item.department}</p>
                  </button>)}
          </CardContent>
        </Card>
      </div>

      {selected ? <InternDetail key={selected.id} intern={selected} />
        : <Card><CardContent className="flex min-h-64 flex-col items-center justify-center text-center"><UsersRound className="mb-3 size-8 text-muted-foreground/50" /><p className="font-medium">Aucun stagiaire sélectionné</p><p className="mt-1 text-sm text-muted-foreground">Recherchez un stagiaire par son e-mail, ou choisissez-en un dans « Mes stagiaires ».</p></CardContent></Card>}
    </div>
  </main>
}

function InternDetail({ intern }: { intern: AvailableIntern }) {
  const assignments = useInternAssignments(intern.id)
  const assign = useAssignPatientsToIntern()
  const unassign = useUnassignPatientsFromIntern()
  const [search, setSearch] = React.useState("")
  const patients = usePatients(1, 100, search)
  const [toAssign, setToAssign] = React.useState<Set<string>>(new Set())
  const [toRemove, setToRemove] = React.useState<Set<string>>(new Set())

  const assigned = assignments.data?.assignments ?? []
  const assignedIds = new Set(assigned.map((item) => item.patientId))
  const candidates = (patients.data?.patients ?? []).filter((item) => !assignedIds.has(item.id))
  const allSelected = candidates.length > 0 && candidates.every((item) => toAssign.has(item.id))

  const submitAssign = async () => {
    try { const result = await assign.mutateAsync({ internId: intern.id, patientIds: [...toAssign] }); toast.success(result.message); setToAssign(new Set()) }
    catch (error) { toast.error("Affectation impossible", { description: errorText(error) }) }
  }
  const submitRemove = async () => {
    try { const result = await unassign.mutateAsync({ internId: intern.id, patientIds: [...toRemove] }); toast.success(result.message); setToRemove(new Set()) }
    catch (error) { toast.error("Retrait impossible", { description: errorText(error) }) }
  }

  return <div className="space-y-5">
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0 pb-3">
        <div><CardTitle className="text-base">Patients confiés à {intern.name}</CardTitle><p className="text-xs text-muted-foreground">{intern.email} · {intern.trainingLevel} · {intern.department}</p></div>
        {toRemove.size > 0 && <Button variant="outline" size="sm" className="text-rose-600" disabled={unassign.isPending} onClick={() => void submitRemove()}>{unassign.isPending ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <UserMinus className="mr-1.5 size-4" />}Retirer ({toRemove.size})</Button>}
      </CardHeader>
      <CardContent>
        {assignments.isLoading ? <Skeleton className="h-16 w-full" />
          : assignments.isError ? <p className="text-sm text-destructive">{errorText(assignments.error)}</p>
            : assigned.length === 0 ? <p className="rounded-lg border border-dashed p-5 text-center text-sm text-muted-foreground">Aucun de vos patients n’est confié à ce stagiaire.</p>
              : <ul className="divide-y rounded-lg border">{assigned.map((item) => <li key={item.id}>
                <label className="flex cursor-pointer items-center gap-3 p-3 hover:bg-muted/50">
                  <input type="checkbox" className="size-4" checked={toRemove.has(item.patientId)} onChange={() => setToRemove((current) => toggle(current, item.patientId))} />
                  <span className="flex-1"><span className="block font-medium">{item.patientName}</span><span className="text-xs text-muted-foreground">Confié le {dateLabel(item.startedAt)}</span></span>
                </label>
              </li>)}</ul>}
      </CardContent>
    </Card>

    <Card>
      <CardHeader className="space-y-3 pb-3">
        <div className="flex flex-row items-center justify-between gap-3">
          <CardTitle className="text-base">Confier d’autres patients</CardTitle>
          <Button size="sm" disabled={toAssign.size === 0 || assign.isPending} onClick={() => void submitAssign()}>{assign.isPending ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <UserPlus className="mr-1.5 size-4" />}Affecter ({toAssign.size})</Button>
        </div>
        <div className="relative"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher parmi vos patients…" className="pl-9" /></div>
      </CardHeader>
      <CardContent>
        {patients.isLoading ? <Skeleton className="h-24 w-full" />
          : patients.isError ? <p className="text-sm text-destructive">Impossible de charger vos patients.</p>
            : candidates.length === 0 ? <p className="rounded-lg border border-dashed p-5 text-center text-sm text-muted-foreground">{search ? "Aucun patient ne correspond." : "Tous vos patients sont déjà confiés à ce stagiaire."}</p>
              : <div className="rounded-lg border">
                <label className="flex cursor-pointer items-center gap-3 border-b bg-muted/40 p-3 text-sm font-medium">
                  <input type="checkbox" className="size-4" checked={allSelected} onChange={() => setToAssign(allSelected ? new Set() : new Set(candidates.map((item) => item.id)))} />
                  Tout sélectionner ({candidates.length})
                </label>
                <ul className="max-h-96 divide-y overflow-y-auto">{candidates.map((item) => <li key={item.id}>
                  <label className="flex cursor-pointer items-center gap-3 p-3 hover:bg-muted/50">
                    <input type="checkbox" className="size-4" checked={toAssign.has(item.id)} onChange={() => setToAssign((current) => toggle(current, item.id))} />
                    <span className="flex-1"><span className="block font-medium">{patientName(item)}</span><span className="text-xs text-muted-foreground">{item.phone} · {item.residence}</span></span>
                  </label>
                </li>)}</ul>
              </div>}
        {(patients.data?.pagination?.totalItems ?? 0) > 100 && <p className="mt-2 text-xs text-muted-foreground">Seuls les 100 premiers patients sont affichés : utilisez la recherche.</p>}
      </CardContent>
    </Card>
  </div>
}
