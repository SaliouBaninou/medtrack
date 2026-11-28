import { useState } from "react"
import { Link } from "react-router"
import { ClipboardList, Pill } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { statusLabels, useDoctorPrescriptions, type PrescriptionStatus } from "@/hooks/use-prescriptions"

const filters: (PrescriptionStatus | "ALL")[] = ["ALL", "DRAFT", "ACTIVE", "PAUSED", "COMPLETED", "CANCELLED"]
const dateLabel = (value?: string | null) => value ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(value)) : "—"

/** Ordonnances du médecin connecté, tous patients confondus. La création se fait depuis le dossier du patient. */
export default function Treatments() {
  const [status, setStatus] = useState<PrescriptionStatus | "ALL">("ACTIVE")
  const query = useDoctorPrescriptions(status)
  const rows = query.data?.prescriptions ?? []

  return <main className="space-y-6 px-4 py-6 md:px-8 lg:px-10">
    <header>
      <p className="text-sm font-medium text-teal-700 dark:text-teal-300">Suivi médical</p>
      <h1 className="mt-1 text-2xl font-extrabold tracking-tight md:text-3xl">Traitements</h1>
      <p className="mt-2 text-sm text-muted-foreground">Vos ordonnances. Pour prescrire, ouvrez le dossier du patient, onglet « Ordonnances ».</p>
    </header>
    <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrer par statut">
      {filters.map((value) => <button key={value} type="button" aria-pressed={status === value} onClick={() => setStatus(value)} className={`rounded-lg px-3 py-1.5 text-sm ${status === value ? "bg-primary text-primary-foreground" : "border hover:bg-muted"}`}>{value === "ALL" ? "Toutes" : statusLabels[value]}</button>)}
    </div>
    <Card className="overflow-hidden">
      {query.isLoading ? <CardContent className="p-4"><Skeleton className="h-32 w-full" /></CardContent>
        : query.isError ? <CardContent className="p-8 text-center text-sm text-destructive">Impossible de charger vos ordonnances.</CardContent>
          : rows.length === 0 ? <CardContent className="flex min-h-56 flex-col items-center justify-center text-center"><span className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-teal-500/10 text-teal-700"><Pill className="size-6" /></span><p className="font-semibold">Aucune ordonnance</p><p className="mt-1 text-sm text-muted-foreground">Aucune ordonnance ne correspond à ce filtre.</p></CardContent>
            : <div className="overflow-x-auto"><Table>
              <TableHeader><TableRow><TableHead className="pl-5">Patient</TableHead><TableHead>Médicaments</TableHead><TableHead>Période</TableHead><TableHead>Statut</TableHead><TableHead className="pr-5 text-right">Dossier</TableHead></TableRow></TableHeader>
              <TableBody>{rows.map((row) => <TableRow key={row.id}>
                <TableCell className="pl-5 font-medium">{row.patientName}</TableCell>
                <TableCell className="text-sm">{row.medications.join(", ") || "—"}</TableCell>
                <TableCell className="text-sm">{dateLabel(row.startDate)} → {row.endDate ? dateLabel(row.endDate) : "au long cours"}</TableCell>
                <TableCell><Badge variant={row.status === "ACTIVE" ? "secondary" : "outline"}>{statusLabels[row.status]}</Badge></TableCell>
                <TableCell className="pr-5 text-right"><Link className="inline-flex items-center gap-1 text-sm text-primary hover:underline" to={`/medecin/patients/${row.patientId}/dossier`}><ClipboardList className="size-4" />Ouvrir</Link></TableCell>
              </TableRow>)}</TableBody>
            </Table></div>}
    </Card>
  </main>
}
