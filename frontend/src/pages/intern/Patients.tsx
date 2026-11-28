import * as React from "react"
import { Link } from "react-router"
import { ChevronLeft, ChevronRight, FolderOpen, Search, UsersRound } from "lucide-react"
import { usePatients, patientName } from "@/hooks/use-patients"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

/** Patients affectés au stagiaire connecté ; le filtrage est fait par l'API (affectations en cours uniquement). */
export default function InternPatients() {
  const [search, setSearch] = React.useState("")
  const [page, setPage] = React.useState(1)
  const query = usePatients(page, 10, search)
  const patients = query.data?.patients ?? []
  const totalPages = Math.max(query.data?.pagination?.totalPages ?? 1, 1)

  return <main className="space-y-6 px-4 py-6 md:px-8 lg:px-10">
    <header>
      <p className="text-sm font-medium text-teal-700 dark:text-teal-300">Suivi médical</p>
      <h1 className="mt-1 text-2xl font-extrabold tracking-tight md:text-3xl">Mes patients</h1>
      <p className="mt-2 text-sm text-muted-foreground">Patients que les médecins vous ont affectés. Vous consultez leur dossier en lecture seule.</p>
    </header>
    <Card className="overflow-hidden rounded-xl border-border/60">
      <div className="flex flex-col gap-3 border-b p-4 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="font-semibold">Patients affectés</h2>
        <div className="relative w-full sm:max-w-sm"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1) }} placeholder="Rechercher un patient…" className="pl-9" /></div>
      </div>
      <div className="overflow-x-auto"><Table>
        <TableHeader><TableRow><TableHead className="pl-5">Patient</TableHead><TableHead>Téléphone</TableHead><TableHead>Résidence</TableHead><TableHead className="pr-6 text-right">Dossier</TableHead></TableRow></TableHeader>
        <TableBody>
          {query.isLoading
            ? Array.from({ length: 4 }).map((_, row) => <TableRow key={row}>{Array.from({ length: 4 }).map((__, cell) => <TableCell key={cell}><Skeleton className="h-4 w-28" /></TableCell>)}</TableRow>)
            : query.isError
              ? <TableRow><TableCell colSpan={4} className="h-32 text-center text-destructive">Impossible de charger vos patients. Votre stage est peut-être clôturé.</TableCell></TableRow>
              : patients.length === 0
                ? <TableRow><TableCell colSpan={4} className="h-36 text-center"><UsersRound className="mx-auto mb-2 size-8 text-muted-foreground/50" /><p className="font-medium">Aucun patient affecté</p><p className="mt-1 text-sm text-muted-foreground">Un médecin doit vous affecter un patient depuis son dossier.</p></TableCell></TableRow>
                : patients.map((item) => <TableRow key={item.id}>
                  <TableCell className="pl-5"><p className="font-semibold">{patientName(item)}</p><p className="text-xs text-muted-foreground">{item.user?.email}</p></TableCell>
                  <TableCell className="text-sm">{item.phone}</TableCell>
                  <TableCell className="text-sm">{item.residence}</TableCell>
                  <TableCell className="pr-6 text-right"><Button variant="outline" size="sm" render={<Link to={`/stagiaire/patients/${item.id}/dossier`} />}><FolderOpen className="mr-1.5 size-4" />Ouvrir</Button></TableCell>
                </TableRow>)}
        </TableBody>
      </Table></div>
      <div className="flex items-center justify-end gap-2 border-t px-4 py-3 text-sm"><span>Page {page} sur {totalPages}</span><Button variant="outline" size="icon" className="size-8" aria-label="Page précédente" disabled={page <= 1 || query.isLoading} onClick={() => setPage((value) => value - 1)}><ChevronLeft /></Button><Button variant="outline" size="icon" className="size-8" aria-label="Page suivante" disabled={page >= totalPages || query.isLoading} onClick={() => setPage((value) => value + 1)}><ChevronRight /></Button></div>
    </Card>
  </main>
}
