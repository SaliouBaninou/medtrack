import { useState } from "react"
import { Loader2, Plus, Search, Trash2, Waypoints, X } from "lucide-react"
import { toast } from "sonner"
import { ApiError } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { SafetyFindings } from "./SafetyFindings"
import { AiSafetyExplanation } from "@/components/ai/AiSafetyExplanation"
import { formatDate } from "@/lib/format"
import { DemoCatalogBanner } from "@/components/drug/DemoCatalogBanner"
import {
  checkPrescriptionSafety, lineChangeReasonLabels, useMedicationSearch, usePatientTreatmentLines, useSavePrescription, useValidatePrescription,
  type LineChangeReason, type MedicationOption, type Prescription, type PrescriptionPayload, type SafetyReport, type Schedule,
} from "@/hooks/use-prescriptions"

type LineState = {
  key: string
  lineageId?: string
  medication: MedicationOption | null
  doseQuantity: string
  doseUnit: string
  scheduleType: Schedule["type"]
  times: string[]
  days: number[]
  everyDays: number
  instructions: string
}

const dayOptions: [number, string][] = [[1, "Lun"], [2, "Mar"], [3, "Mer"], [4, "Jeu"], [5, "Ven"], [6, "Sam"], [7, "Dim"]]
const today = () => new Date().toISOString().slice(0, 10)
let counter = 0
const emptyLine = (): LineState => ({ key: `new-${++counter}`, medication: null, doseQuantity: "1", doseUnit: "comprimé", scheduleType: "DAILY", times: ["08:00"], days: [1, 2, 3, 4, 5], everyDays: 2, instructions: "" })

const fromPrescription = (prescription: Prescription): LineState[] => prescription.items.map((item) => ({
  key: item.lineageId,
  lineageId: item.lineageId,
  medication: { id: item.medication.id, brandName: item.medication.brandName, inn: item.medication.inn, dosage: item.medication.dosage, form: item.medication.form, classCodes: item.medication.isArv ? ["ARV"] : [] },
  doseQuantity: item.doseQuantity,
  doseUnit: item.doseUnit,
  scheduleType: item.schedule.type,
  times: item.schedule.times,
  days: item.schedule.type === "WEEKLY" ? item.schedule.days : [1, 2, 3, 4, 5],
  everyDays: item.schedule.type === "INTERVAL" ? item.schedule.everyDays : 2,
  instructions: item.instructions ?? "",
}))

const toSchedule = (line: LineState): Schedule => {
  const times = [...new Set(line.times.filter(Boolean))].sort()
  if (line.scheduleType === "WEEKLY") return { type: "WEEKLY", days: [...line.days].sort((a, b) => a - b), times }
  if (line.scheduleType === "INTERVAL") return { type: "INTERVAL", everyDays: line.everyDays, times }
  return { type: "DAILY", times }
}

const isArv = (medication: MedicationOption | null) => Boolean(medication?.classCodes?.includes("ARV"))
const shortDate = (value: string) => formatDate(value)

const medicationLabel = (medication: MedicationOption) => [medication.brandName, medication.dosage, medication.form].filter(Boolean).join(" · ")

type Props = {
  patientId: string
  diagnoses: { id: string; name: string }[]
  /** Ordonnance à modifier ; absente pour une création. */
  prescription: Prescription | null
  open: boolean
  onClose: () => void
}

export function PrescriptionForm({ patientId, diagnoses, prescription, open, onClose }: Props) {
  const [startDate, setStartDate] = useState(prescription?.startDate ?? today())
  const [endDate, setEndDate] = useState(prescription?.endDate ?? "")
  const [diagnosisId, setDiagnosisId] = useState(prescription?.diagnosis?.id ?? "")
  const [instructions, setInstructions] = useState(prescription?.instructions ?? "")
  const [lines, setLines] = useState<LineState[]>(prescription ? fromPrescription(prescription) : [emptyLine()])
  const [step, setStep] = useState<"edit" | "review">("edit")
  const [report, setReport] = useState<SafetyReport | null>(null)
  const [acknowledged, setAcknowledged] = useState<Set<string>>(new Set())
  const [justification, setJustification] = useState("")
  const [checking, setChecking] = useState(false)
  const save = useSavePrescription(patientId)
  const validate = useValidatePrescription(patientId)
  // Nouvelle ordonnance ou brouillon : on peut garder un brouillon ou valider ; ordonnance validée : modification versionnée.
  const isDraft = prescription?.status === "DRAFT"
  const offersDraft = !prescription || isDraft
  // Ligne thérapeutique ARV (F07) : par défaut la ligne en vigueur du patient ; une autre ligne demande la cause du changement.
  const lineInfo = usePatientTreatmentLines(patientId)
  const currentLine = lineInfo.data?.current?.line ?? null
  const [chosenLine, setChosenLine] = useState<number | null>(prescription?.treatmentLine ?? null)
  const [changeReason, setChangeReason] = useState<LineChangeReason | "">("")
  const [changeNote, setChangeNote] = useState("")
  const containsArv = lines.some((line) => isArv(line.medication))
  const treatmentLine = containsArv ? chosenLine ?? currentLine : null
  const lineChanges = containsArv && currentLine !== null && treatmentLine !== null && treatmentLine !== currentLine
  const lineIncomplete = containsArv && (treatmentLine === null || (lineChanges && (!changeReason || (changeReason === "OTHER" && changeNote.trim().length < 3))))

  const updateLine = (key: string, patch: Partial<LineState>) => setLines((current) => current.map((line) => line.key === key ? { ...line, ...patch } : line))
  const incomplete = lines.some((line) => !line.medication || !line.doseQuantity.trim() || !line.doseUnit.trim() || line.times.filter(Boolean).length === 0 || (line.scheduleType === "WEEKLY" && line.days.length === 0))

  const payload = (withOverride: boolean): PrescriptionPayload => ({
    diagnosisId: diagnosisId || null,
    startDate,
    endDate: endDate || null,
    ...(instructions.trim() ? { instructions: instructions.trim() } : {}),
    items: lines.map((line) => ({
      ...(line.lineageId ? { lineageId: line.lineageId } : {}),
      medicationId: line.medication!.id,
      doseQuantity: line.doseQuantity.trim(),
      doseUnit: line.doseUnit.trim(),
      schedule: toSchedule(line),
      ...(line.instructions.trim() ? { instructions: line.instructions.trim() } : {}),
    })),
    ...(withOverride ? { safetyOverride: { justification: justification.trim(), acknowledgedKeys: [...acknowledged] } } : {}),
    treatmentLine,
    ...(lineChanges && changeReason ? { lineChange: { reason: changeReason, ...(changeNote.trim() ? { note: changeNote.trim() } : {}) } } : {}),
  })

  const submit = async (withOverride: boolean) => {
    try {
      const body = payload(withOverride)
      let message: string
      if (isDraft) {
        // Brouillon : enregistrer d'abord les changements, puis valider (le serveur refait le contrôle et enregistre la ligne ARV).
        await save.mutateAsync({ prescriptionId: prescription!.id, payload: { ...body, safetyOverride: undefined, lineChange: undefined } })
        message = (await validate.mutateAsync({ prescriptionId: prescription!.id, payload: { ...(body.safetyOverride ? { safetyOverride: body.safetyOverride } : {}), ...(body.lineChange ? { lineChange: body.lineChange } : {}) } })).message
      } else {
        message = (await save.mutateAsync({ ...(prescription ? { prescriptionId: prescription.id } : {}), payload: body })).message
      }
      toast.success(message)
      onClose()
    } catch (error) {
      // Le serveur refait le contrôle : si la situation a changé entre-temps, il renvoie les alertes à jour.
      if (error instanceof ApiError && error.status === 409 && typeof error.data === "object" && error.data && "safety" in error.data) {
        setReport((error.data as { safety: SafetyReport }).safety)
        setStep("review")
        toast.warning("De nouvelles alertes de sécurité sont à examiner.")
        return
      }
      toast.error("Enregistrement impossible", { description: error instanceof Error ? error.message : "Réessayez." })
    }
  }

  /** Brouillon : enregistré tel quel, sans contrôle bloquant ni prise planifiée. */
  const saveDraft = async () => {
    try {
      const body = { ...payload(false), lineChange: undefined }
      const result = await save.mutateAsync(prescription ? { prescriptionId: prescription.id, payload: body } : { payload: { ...body, asDraft: true } })
      toast.success(result.message)
      onClose()
    } catch (error) {
      toast.error("Brouillon non enregistré", { description: error instanceof Error ? error.message : "Réessayez." })
    }
  }

  const review = async () => {
    setChecking(true)
    try {
      // Un renouvellement remplace l'ordonnance d'origine : elle ne compte pas comme doublon.
      const { safety } = await checkPrescriptionSafety(patientId, lines.map((line) => line.medication!.id), prescription?.renewedFromId ?? prescription?.id)
      setReport(safety)
      setAcknowledged(new Set())
      if (safety.findings.length === 0) await submit(false)
      else setStep("review")
    } catch (error) {
      toast.error("Vérification impossible", { description: error instanceof Error ? error.message : "Réessayez." })
    } finally {
      setChecking(false)
    }
  }

  const blockingKeys = report?.findings.filter((finding) => finding.requiresJustification).map((finding) => finding.key) ?? []
  const canOverride = blockingKeys.every((key) => acknowledged.has(key)) && justification.trim().length >= 10
  const busy = checking || save.isPending || validate.isPending

  return <Dialog open={open} onOpenChange={(value) => { if (!value && !busy) onClose() }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
      <DialogHeader>
        <DialogTitle>{isDraft ? (prescription?.renewedFromId ? "Renouvellement — relire et valider" : "Brouillon — relire et valider") : prescription ? `Modifier l’ordonnance${prescription.number ? ` ${prescription.number}` : ""}` : "Nouvelle ordonnance"}</DialogTitle>
        <DialogDescription>{step === "edit" ? (offersDraft ? "Un brouillon n’est pas visible du patient et ne déclenche aucune prise. La validation vérifie interactions, doublons et allergies, puis attribue un numéro." : "Les interactions, doublons et allergies sont vérifiés avant l’enregistrement.") : "Examinez les alertes avant de valider."}</DialogDescription>
      </DialogHeader>

      <DemoCatalogBanner compact />
      {step === "edit" && <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1.5 text-sm"><span className="font-medium">Début *</span><Input type="date" required value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label>
          <label className="grid gap-1.5 text-sm"><span className="font-medium">Fin <span className="font-normal text-muted-foreground">(vide = au long cours)</span></span><Input type="date" min={startDate} value={endDate} onChange={(event) => setEndDate(event.target.value)} /></label>
          <label className="grid gap-1.5 text-sm"><span className="font-medium">Diagnostic lié</span><select className="h-9 rounded-lg border bg-background px-2" value={diagnosisId} onChange={(event) => setDiagnosisId(event.target.value)}><option value="">Aucun</option>{diagnoses.map((diagnosis) => <option key={diagnosis.id} value={diagnosis.id}>{diagnosis.name}</option>)}</select></label>
        </div>

        <div className="space-y-3">
          {lines.map((line, index) => <LineEditor key={line.key} index={index} line={line} canRemove={lines.length > 1} onChange={(patch) => updateLine(line.key, patch)} onRemove={() => setLines((current) => current.filter((item) => item.key !== line.key))} />)}
          <Button type="button" variant="outline" size="sm" onClick={() => setLines((current) => [...current, emptyLine()])}><Plus className="mr-1.5 size-4" />Ajouter un médicament</Button>
        </div>

        {containsArv && <section className="space-y-3 rounded-xl border border-teal-200 bg-teal-50/60 p-4 dark:border-teal-900 dark:bg-teal-950/30" aria-label="Ligne thérapeutique ARV">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-sm font-semibold"><Waypoints className="size-4 text-teal-700 dark:text-teal-300" />Ligne thérapeutique ARV *</p>
            <p className="text-xs text-muted-foreground">{lineInfo.isLoading ? "Chargement de l’historique…" : currentLine ? `Actuellement en ligne ${currentLine} depuis le ${shortDate(lineInfo.data!.current!.since)}` : "Première prescription d’ARV pour ce patient"}</p>
          </div>
          <div className="flex gap-2" role="radiogroup" aria-label="Ligne thérapeutique">
            {[1, 2, 3].map((value) => <button key={value} type="button" role="radio" aria-checked={treatmentLine === value} onClick={() => setChosenLine(value)}
              className={`flex-1 rounded-lg border px-3 py-2 text-sm font-semibold transition-colors ${treatmentLine === value ? "border-teal-700 bg-teal-700 text-white dark:border-teal-500 dark:bg-teal-600" : "bg-background hover:bg-muted"}`}>
              Ligne {value}{value === currentLine ? <span className="ml-1 font-normal opacity-80">(actuelle)</span> : null}
            </button>)}
          </div>
          {lineChanges && <div className="grid gap-3 sm:grid-cols-[220px_1fr]">
            <label className="grid gap-1.5 text-sm"><span className="font-medium">Cause du passage en ligne {treatmentLine} *</span>
              <select className="h-9 rounded-lg border bg-background px-2" value={changeReason} onChange={(event) => setChangeReason(event.target.value as LineChangeReason | "")}>
                <option value="">Choisir…</option>
                {(Object.keys(lineChangeReasonLabels) as (LineChangeReason | "INITIAL")[]).filter((code) => code !== "INITIAL").map((code) => <option key={code} value={code}>{lineChangeReasonLabels[code]}</option>)}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm"><span className="font-medium">Précision{changeReason === "OTHER" ? " *" : ""}</span><Input value={changeNote} maxLength={1000} onChange={(event) => setChangeNote(event.target.value)} placeholder="Ex. : charge virale > 1 000 copies/ml à deux contrôles" /></label>
            <p className="text-xs text-muted-foreground sm:col-span-2">Le changement de ligne est enregistré dans l’historique du patient et compté dans les statistiques de l’établissement. Pensez à arrêter l’ancien schéma s’il est encore actif.</p>
          </div>}
        </section>}

        <label className="grid gap-1.5 text-sm"><span className="font-medium">Consignes générales pour le patient</span><textarea className="min-h-16 rounded-lg border bg-background px-3 py-2" maxLength={2000} value={instructions} onChange={(event) => setInstructions(event.target.value)} placeholder="Ex. : ne pas consommer d’alcool pendant le traitement." /></label>

        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Annuler</Button>
          {offersDraft && <Button type="button" variant="secondary" disabled={incomplete || !startDate || busy} onClick={() => void saveDraft()}>Enregistrer en brouillon</Button>}
          <Button type="button" disabled={incomplete || lineIncomplete || !startDate || busy} onClick={() => void review()}>{busy && <Loader2 className="mr-2 size-4 animate-spin" />}{offersDraft ? "Vérifier et valider" : "Vérifier et enregistrer"}</Button>
        </DialogFooter>
      </div>}

      {step === "review" && report && <div className="space-y-4">
        <SafetyFindings report={report} acknowledged={acknowledged} onToggle={(key) => setAcknowledged((current) => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next })} />
        <AiSafetyExplanation patientId={patientId} report={report} medicationIds={lines.map((line) => line.medication!.id)} excludePrescriptionId={prescription?.renewedFromId ?? prescription?.id} />
        {blockingKeys.length > 0 && <label className="grid gap-1.5 text-sm"><span className="font-medium">Justification de la prescription malgré les alertes *</span><textarea className="min-h-20 rounded-lg border bg-background px-3 py-2" maxLength={2000} value={justification} onChange={(event) => setJustification(event.target.value)} placeholder="Ex. : bénéfice attendu supérieur au risque, surveillance renforcée prévue." /><span className="text-xs text-muted-foreground">Cochez chaque alerte et justifiez votre décision (10 caractères minimum). La justification est conservée avec l’ordonnance.</span></label>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={() => setStep("edit")}>Revenir à l’ordonnance</Button>
          {blockingKeys.length > 0
            ? <Button type="button" variant="destructive" disabled={!canOverride || busy} onClick={() => void submit(true)}>{busy && <Loader2 className="mr-2 size-4 animate-spin" />}{offersDraft ? "Valider malgré les alertes" : "Enregistrer malgré les alertes"}</Button>
            : <Button type="button" disabled={busy} onClick={() => void submit(false)}>{busy && <Loader2 className="mr-2 size-4 animate-spin" />}{offersDraft ? "Valider l’ordonnance" : "Enregistrer"}</Button>}
        </DialogFooter>
      </div>}
    </DialogContent>
  </Dialog>
}

function LineEditor({ index, line, canRemove, onChange, onRemove }: { index: number; line: LineState; canRemove: boolean; onChange: (patch: Partial<LineState>) => void; onRemove: () => void }) {
  const [search, setSearch] = useState("")
  const results = useMedicationSearch(search)

  return <fieldset className="space-y-3 rounded-xl border p-4">
    <div className="flex items-center justify-between"><legend className="text-sm font-semibold">Médicament {index + 1}</legend>{canRemove && <Button type="button" variant="ghost" size="icon" className="size-8 text-rose-600" aria-label="Retirer ce médicament" onClick={onRemove}><Trash2 className="size-4" /></Button>}</div>

    {line.medication
      ? <div className="flex items-center justify-between gap-2 rounded-lg bg-muted/60 px-3 py-2 text-sm"><span className="font-medium">{medicationLabel(line.medication)}{isArv(line.medication) && <span className="ml-2 rounded bg-teal-100 px-1.5 py-0.5 text-xs font-semibold text-teal-800 dark:bg-teal-900/60 dark:text-teal-200">ARV</span>}</span><Button type="button" variant="ghost" size="icon" className="size-7" aria-label="Changer de médicament" onClick={() => onChange({ medication: null })}><X className="size-4" /></Button></div>
      : <div className="relative">
        <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
        <Input className="pl-9" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher dans le catalogue (nom, DCI, principe actif)…" />
        {search.trim().length >= 2 && <div className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border bg-popover shadow-md">
          {results.isFetching ? <p className="p-3 text-sm text-muted-foreground">Recherche…</p>
            : results.isError ? <p className="p-3 text-sm text-destructive">La recherche a échoué : {results.error instanceof Error ? results.error.message : "réessayez."}</p>
            : results.data?.items.length ? results.data.items.map((medication) => <button key={medication.id} type="button" className="block w-full border-b p-2.5 text-left text-sm last:border-b-0 hover:bg-muted" onClick={() => { onChange({ medication }); setSearch("") }}><span className="font-medium">{medication.brandName}</span>{isArv(medication) && <span className="ml-2 rounded bg-teal-100 px-1.5 py-0.5 text-xs font-semibold text-teal-800 dark:bg-teal-900/60 dark:text-teal-200">ARV</span>}<span className="block text-xs text-muted-foreground">{[medication.inn, medication.dosage, medication.form].filter(Boolean).join(" · ")}</span></button>)
              : <p className="p-3 text-sm text-muted-foreground">Aucun médicament actif ne correspond.</p>}
        </div>}
      </div>}

    <div className="grid gap-3 sm:grid-cols-3">
      <label className="grid gap-1.5 text-sm"><span className="font-medium">Quantité par prise *</span><Input value={line.doseQuantity} maxLength={50} onChange={(event) => onChange({ doseQuantity: event.target.value })} placeholder="1" /></label>
      <label className="grid gap-1.5 text-sm"><span className="font-medium">Unité *</span><Input value={line.doseUnit} maxLength={50} onChange={(event) => onChange({ doseUnit: event.target.value })} placeholder="comprimé" /></label>
      <label className="grid gap-1.5 text-sm"><span className="font-medium">Fréquence</span><select className="h-9 rounded-lg border bg-background px-2" value={line.scheduleType} onChange={(event) => onChange({ scheduleType: event.target.value as Schedule["type"] })}><option value="DAILY">Chaque jour</option><option value="WEEKLY">Certains jours</option><option value="INTERVAL">Tous les N jours</option></select></label>
    </div>

    {line.scheduleType === "WEEKLY" && <div className="flex flex-wrap gap-1.5" role="group" aria-label="Jours de prise">{dayOptions.map(([day, label]) => { const active = line.days.includes(day); return <button key={day} type="button" aria-pressed={active} className={`rounded-md border px-2.5 py-1 text-xs ${active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted"}`} onClick={() => onChange({ days: active ? line.days.filter((value) => value !== day) : [...line.days, day] })}>{label}</button> })}</div>}
    {line.scheduleType === "INTERVAL" && <label className="flex items-center gap-2 text-sm">Tous les <Input type="number" min={2} max={30} className="w-20" value={line.everyDays} onChange={(event) => onChange({ everyDays: Math.min(30, Math.max(2, Number(event.target.value) || 2)) })} /> jours</label>}

    <div className="space-y-1.5 text-sm">
      <span className="font-medium">Heures de prise *</span>
      <div className="flex flex-wrap items-center gap-2">
        {line.times.map((time, position) => <div key={position} className="flex items-center gap-1"><Input type="time" className="w-28" value={time} onChange={(event) => onChange({ times: line.times.map((value, i) => i === position ? event.target.value : value) })} />{line.times.length > 1 && <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="Retirer cette heure" onClick={() => onChange({ times: line.times.filter((_, i) => i !== position) })}><X className="size-3.5" /></Button>}</div>)}
        {line.times.length < 12 && <Button type="button" variant="outline" size="sm" onClick={() => onChange({ times: [...line.times, "20:00"] })}><Plus className="mr-1 size-3.5" />Heure</Button>}
      </div>
    </div>

    <label className="grid gap-1.5 text-sm"><span className="font-medium">Consigne pour ce médicament</span><Input value={line.instructions} maxLength={1000} onChange={(event) => onChange({ instructions: event.target.value })} placeholder="Ex. : pendant le repas" /></label>
  </fieldset>
}
