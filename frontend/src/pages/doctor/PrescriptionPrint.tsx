import { useParams } from "react-router"
import { Loader2, Printer, ShieldAlert } from "lucide-react"
import { Button } from "@/components/ui/button"
import { scheduleLabel, statusLabels, usePrintablePrescription } from "@/hooks/use-prescriptions"

const longDate = (value: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${value.slice(0, 10)}T12:00:00Z`))
const dateTime = (value: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short" }).format(new Date(value))
const ageOf = (dateOfBirth: string) => {
  const birth = new Date(dateOfBirth); const now = new Date()
  let years = now.getFullYear() - birth.getFullYear()
  if (now.getMonth() < birth.getMonth() || (now.getMonth() === birth.getMonth() && now.getDate() < birth.getDate())) years--
  return years
}
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
const lineLabel = (line: number) => line === 1 ? "1re ligne" : `${line}e ligne`

/**
 * Ordonnance imprimable (A4) : en-tête de l'établissement, prescripteur, patient (code MedTrack), diagnostic associé,
 * ligne ARV, médicaments avec DCI et posologie en toutes lettres. Une ordonnance qui n'est plus en cours est marquée « copie ».
 */
export default function PrescriptionPrint() {
  const { patientId = "", prescriptionId = "" } = useParams()
  const query = usePrintablePrescription(patientId, prescriptionId)

  if (query.isLoading) return <main className="flex min-h-screen items-center justify-center"><Loader2 className="size-6 animate-spin text-muted-foreground" /></main>
  if (query.isError || !query.data) return <main className="mx-auto max-w-xl p-8 text-center"><ShieldAlert className="mx-auto mb-3 size-8 text-destructive" /><p className="font-semibold">Ordonnance non imprimable</p><p className="mt-2 text-sm text-muted-foreground">{query.error instanceof Error ? query.error.message : "Elle est introuvable ou ne vous est pas accessible."}</p></main>

  const { prescription: rx, etablissement, prescriber, patient, diagnosis, items } = query.data
  const notCurrent = rx.status !== "ACTIVE"

  return <div className="min-h-screen bg-muted/40 py-6 print:bg-white print:py-0">
    <div className="mx-auto mb-4 flex max-w-[210mm] items-center justify-between gap-3 px-4 print:hidden">
      <p className="text-sm text-muted-foreground">Vérifiez l’ordonnance, puis imprimez-la ou enregistrez-la en PDF depuis la fenêtre d’impression.</p>
      <Button onClick={() => window.print()}><Printer className="mr-2 size-4" />Imprimer / PDF</Button>
    </div>

    <article className="relative mx-auto min-h-[297mm] max-w-[210mm] bg-white p-[16mm] text-[11pt] leading-snug text-black shadow-sm print:min-h-0 print:max-w-none print:p-0 print:shadow-none">
      {notCurrent && <p className="mb-4 rounded border-2 border-black px-3 py-2 text-center text-[10pt] font-bold uppercase tracking-wide">Copie — ordonnance {statusLabels[rx.status].toLowerCase()} : ne permet pas de délivrance</p>}

      <header className="flex items-start justify-between gap-6 border-b-2 border-black pb-4">
        <div>
          <p className="text-[14pt] font-bold">{etablissement?.name ?? "Établissement"}</p>
          {etablissement && <p className="text-[10pt]">{[etablissement.address, etablissement.city].filter(Boolean).join(", ")}<br />Tél. {etablissement.phone}{etablissement.email ? ` · ${etablissement.email}` : ""}</p>}
        </div>
        <div className="text-right">
          <p className="text-[13pt] font-bold uppercase tracking-wide">Ordonnance</p>
          <p className="font-mono text-[11pt] font-semibold">N° {rx.number}</p>
          <p className="text-[10pt]">Le {longDate(rx.validatedAt)}</p>
        </div>
      </header>

      <section className="mt-4 grid grid-cols-2 gap-6 text-[10.5pt]">
        <div>
          <p className="text-[9pt] font-semibold uppercase tracking-wide text-neutral-600">Prescripteur</p>
          <p className="font-semibold">Dr {prescriber?.name ?? "—"}</p>
          {prescriber?.specialty && <p>{prescriber.specialty}{prescriber.department ? ` · ${prescriber.department}` : ""}</p>}
          {prescriber?.professionalId && <p>N° professionnel : {prescriber.professionalId}</p>}
        </div>
        <div>
          <p className="text-[9pt] font-semibold uppercase tracking-wide text-neutral-600">Patient</p>
          <p className="font-semibold">{patient?.name ?? "—"}</p>
          {patient && <p>{patient.gender} · {ageOf(patient.dateOfBirth)} ans (né·e le {longDate(patient.dateOfBirth)})</p>}
          {patient && <p>Code MedTrack : <span className="font-mono font-semibold">{patient.code}</span>{patient.fileNumber ? ` · Dossier n° ${patient.fileNumber}` : ""}</p>}
        </div>
      </section>

      {(diagnosis || rx.treatmentLine) && <section className="mt-4 space-y-0.5 border-y border-neutral-300 py-2 text-[10.5pt]">
        {diagnosis && <p><span className="font-semibold">Diagnostic :</span> {diagnosis.name}{diagnosis.code ? ` (${diagnosis.code})` : ""}</p>}
        {rx.treatmentLine && <p><span className="font-semibold">Traitement antirétroviral :</span> {lineLabel(rx.treatmentLine)}</p>}
      </section>}

      <ol className="mt-6 space-y-4">
        {items.map((item, index) => <li key={index} className="break-inside-avoid">
          <p className="font-semibold">{index + 1}. {item.brandName}{item.inn ? <span className="font-normal"> ({item.inn})</span> : null}</p>
          <p className="pl-5 text-[10.5pt]">{[item.dosage, item.form, item.route].filter(Boolean).join(" · ")}</p>
          <p className="pl-5"><span className="font-semibold">{item.doseQuantity}{item.quantityInWords ? ` (${item.quantityInWords})` : ""} {item.doseUnit}</span> — {scheduleLabel(item.schedule).toLowerCase()}</p>
          {item.instructions && <p className="pl-5 text-[10.5pt] italic">{item.instructions}</p>}
        </li>)}
      </ol>

      <section className="mt-6 text-[10.5pt]">
        <p><span className="font-semibold">Durée du traitement :</span> {rx.endDate ? `du ${longDate(rx.startDate)} au ${longDate(rx.endDate)} (${days(rx.startDate, rx.endDate)} jours)` : `à partir du ${longDate(rx.startDate)}, au long cours`}</p>
        {rx.instructions && <p className="mt-2"><span className="font-semibold">Consignes :</span> {rx.instructions}</p>}
      </section>

      <footer className="mt-10 flex items-end justify-between gap-6 break-inside-avoid">
        <p className="max-w-[55%] text-[8.5pt] text-neutral-600">Ordonnance validée électroniquement dans MedTrack le {dateTime(rx.validatedAt)} par Dr {prescriber?.name ?? "—"}. Document confidentiel contenant des données de santé.</p>
        <div className="h-28 w-64 border border-neutral-400 p-2 text-[9pt] text-neutral-600">Signature et cachet du prescripteur</div>
      </footer>
    </article>
  </div>
}
