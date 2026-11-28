import { useState } from "react"
import { Ban, CheckCircle2, ClipboardList, Pause, Pencil, Play, Plus, Printer, RefreshCw, ShieldAlert } from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { PrescriptionForm } from "./PrescriptionForm"
import { ArvLineCard } from "./ArvLineCard"
import { lineBadgeClass, scheduleLabel, statusLabels, usePatientPrescriptions, useRenewPrescription, useSetPrescriptionStatus, type Prescription } from "@/hooks/use-prescriptions"
import { api } from "@/lib/api"

const dateLabel = (value?: string | null) => value ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(value)) : "—"
const statusVariant = (status: Prescription["status"]) => status === "ACTIVE" ? "secondary" : "outline"
const dateTimeLabel = (value: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value))
/** Un brouillon abandonné n'a jamais été validé : il reste visible pour l'équipe, sans numéro. */
const displayStatus = (prescription: Prescription) => prescription.status === "CANCELLED" && !prescription.validatedAt ? "Brouillon abandonné" : statusLabels[prescription.status]
const canRenew = (prescription: Prescription) => Boolean(prescription.validatedAt) && ["ACTIVE", "PAUSED", "COMPLETED"].includes(prescription.status)

type StatusChange = { prescription: Prescription; status: "ACTIVE" | "PAUSED" | "CANCELLED" }

/** Ordonnances du patient dans le dossier : création, modification, pause, reprise et arrêt (médecin) ; lecture seule (stagiaire). */
export function PrescriptionsPanel({ patientId, diagnoses, readOnly }: { patientId: string; diagnoses: { id: string; name: string }[]; readOnly: boolean }) {
  const query = usePatientPrescriptions(patientId)
  const setStatus = useSetPrescriptionStatus(patientId)
  const renew = useRenewPrescription(patientId)
  const client = useQueryClient()
  const [editing, setEditing] = useState<Prescription | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [change, setChange] = useState<StatusChange | null>(null)
  const [reason, setReason] = useState("")
  const prescriptions = query.data?.prescriptions ?? []

  const openForm = (prescription: Prescription | null) => { setEditing(prescription); setFormOpen(true) }
  const applyStatus = async () => {
    if (!change) return
    try {
      const result = await setStatus.mutateAsync({ prescriptionId: change.prescription.id, status: change.status, ...(reason.trim() ? { reason: reason.trim() } : {}) })
      toast.success(result.message)
      setChange(null); setReason("")
    } catch (error) {
      toast.error("Action impossible", { description: error instanceof Error ? error.message : "Réessayez." })
    }
  }
  const needsReason = change?.status !== "ACTIVE"
  const isDraftDiscard = change?.prescription.status === "DRAFT"

  /** Renouveler : le serveur crée un brouillon prérempli, ouvert aussitôt pour relecture et validation. */
  const renewFrom = async (prescription: Prescription) => {
    try {
      const result = await renew.mutateAsync(prescription.id)
      toast.success(result.message)
      const fresh = await client.fetchQuery({ queryKey: ["prescriptions", patientId], queryFn: () => api.get<{ prescriptions: Prescription[] }>(`/patients/${patientId}/prescriptions`) })
      const draft = fresh.prescriptions.find((item) => item.id === result.prescriptionId)
      if (draft) openForm(draft)
    } catch (error) {
      const data = (error as { data?: { code?: string; prescriptionId?: string } }).data
      const existing = data?.code === "RENEWAL_DRAFT_EXISTS" ? prescriptions.find((item) => item.id === data.prescriptionId) : undefined
      if (existing) { toast.info("Un renouvellement est déjà en brouillon : il est ouvert."); openForm(existing); return }
      toast.error("Renouvellement impossible", { description: error instanceof Error ? error.message : "Réessayez." })
    }
  }

  return <div className="space-y-4">
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
      <div><h2 className="flex items-center gap-2 text-lg font-semibold"><ClipboardList className="size-5" />Ordonnances</h2><p className="text-sm text-muted-foreground">Brouillon, puis validation (numéro et signature). Les modifications créent une nouvelle version de la ligne ; l’historique est conservé.</p></div>
      {!readOnly && <Button onClick={() => openForm(null)}><Plus className="mr-2 size-4" />Nouvelle ordonnance</Button>}
    </div>

    <ArvLineCard patientId={patientId} />

    {query.isLoading ? <Skeleton className="h-40 w-full" />
      : query.isError ? <p className="text-sm text-destructive">Impossible de charger les ordonnances.</p>
        : prescriptions.length === 0 ? <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">Aucune ordonnance pour ce patient.</CardContent></Card>
          : prescriptions.map((prescription) => {
            const editable = prescription.status === "ACTIVE" || prescription.status === "PAUSED"
            const draft = prescription.status === "DRAFT"
            return <Card key={prescription.id} className={draft ? "border-dashed border-amber-400" : editable ? "" : "opacity-75"}>
              <CardContent className="space-y-3 p-4">
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
                  <div>
                    <div className="flex flex-wrap items-center gap-2"><Badge variant={statusVariant(prescription.status)} className={draft ? "border-amber-400 text-amber-800 dark:text-amber-200" : ""}>{displayStatus(prescription)}</Badge>{prescription.number && <span className="font-mono text-sm font-semibold">{prescription.number}</span>}{prescription.treatmentLine && <Badge variant="outline" className={lineBadgeClass(prescription.treatmentLine)}>ARV · Ligne {prescription.treatmentLine}</Badge>}<span className="text-sm text-muted-foreground">Du {dateLabel(prescription.startDate)} {prescription.endDate ? `au ${dateLabel(prescription.endDate)}` : "· au long cours"}</span></div>
                    <p className="mt-1 text-xs text-muted-foreground">{prescription.validatedAt ? `Validée par ${prescription.validatedByName ?? prescription.doctorName} le ${dateTimeLabel(prescription.validatedAt)}` : `Préparée par ${prescription.doctorName} le ${dateLabel(prescription.createdAt)}`}{prescription.diagnosis ? ` · ${prescription.diagnosis.name}` : ""}{prescription.renewedFromId ? " · renouvellement" : ""}</p>
                    {draft && <p className="mt-1 text-xs font-medium text-amber-800 dark:text-amber-200">Non visible du patient, aucune prise planifiée tant qu’elle n’est pas validée.</p>}
                    {prescription.statusReason && prescription.status !== "ACTIVE" && <p className="mt-1 text-xs">Motif : {prescription.statusReason}</p>}
                  </div>
                  {!readOnly && draft && <div className="flex flex-wrap gap-1.5">
                    <Button size="sm" onClick={() => openForm(prescription)}><CheckCircle2 className="mr-1.5 size-3.5" />Relire et valider</Button>
                    <Button variant="outline" size="sm" className="text-rose-600" onClick={() => setChange({ prescription, status: "CANCELLED" })}><Ban className="mr-1.5 size-3.5" />Abandonner</Button>
                  </div>}
                  {!readOnly && !draft && prescription.validatedAt && <div className="flex flex-wrap gap-1.5 sm:order-last sm:w-full sm:justify-end">
                    <Button variant="outline" size="sm" render={<a href={`/medecin/patients/${patientId}/ordonnances/${prescription.id}/impression`} target="_blank" rel="noopener" />}><Printer className="mr-1.5 size-3.5" />Imprimer</Button>
                    {canRenew(prescription) && <Button variant="outline" size="sm" disabled={renew.isPending} onClick={() => void renewFrom(prescription)}><RefreshCw className="mr-1.5 size-3.5" />Renouveler</Button>}
                  </div>}
                  {!readOnly && editable && <div className="flex flex-wrap gap-1.5">
                    <Button variant="outline" size="sm" onClick={() => openForm(prescription)}><Pencil className="mr-1.5 size-3.5" />Modifier</Button>
                    {prescription.status === "ACTIVE"
                      ? <Button variant="outline" size="sm" onClick={() => setChange({ prescription, status: "PAUSED" })}><Pause className="mr-1.5 size-3.5" />Pause</Button>
                      : <Button variant="outline" size="sm" onClick={() => setChange({ prescription, status: "ACTIVE" })}><Play className="mr-1.5 size-3.5" />Reprendre</Button>}
                    <Button variant="outline" size="sm" className="text-rose-600" onClick={() => setChange({ prescription, status: "CANCELLED" })}><Ban className="mr-1.5 size-3.5" />Arrêter</Button>
                  </div>}
                </div>
                <ul className="divide-y rounded-lg border">{prescription.items.map((item) => <li key={item.id} className="p-3 text-sm">
                  <p className="font-medium">{item.medication.brandName}{item.medication.dosage ? ` · ${item.medication.dosage}` : ""}{item.medication.isArv && <span className="ml-2 rounded bg-teal-100 px-1.5 py-0.5 text-xs font-semibold text-teal-800 dark:bg-teal-900/60 dark:text-teal-200">ARV</span>}{item.version > 1 && <span className="ml-2 text-xs font-normal text-muted-foreground">version {item.version}</span>}</p>
                  <p>{item.doseQuantity} {item.doseUnit} — {scheduleLabel(item.schedule)}</p>
                  {item.instructions && <p className="text-xs text-muted-foreground">{item.instructions}</p>}
                </li>)}</ul>
                {prescription.instructions && <p className="text-sm"><span className="font-medium">Consignes : </span>{prescription.instructions}</p>}
                {(prescription.safetyOverrides?.length ?? 0) > 0 && <div className="rounded-lg border border-rose-300/60 bg-rose-50/40 p-3 text-xs dark:bg-rose-950/10">
                  <p className="flex items-center gap-1.5 font-semibold"><ShieldAlert className="size-3.5 text-rose-700" />Prescrite malgré {prescription.safetyOverrides![0]!.findings.length} alerte(s) de sécurité</p>
                  {prescription.safetyOverrides!.map((override) => <p key={override.id} className="mt-1">{dateLabel(override.createdAt)} — {override.justification} <span className="text-muted-foreground">({override.findings.map((finding) => finding.medications.join(" + ")).join(" ; ")})</span></p>)}
                </div>}
              </CardContent>
            </Card>
          })}

    {formOpen && <PrescriptionForm key={editing?.id ?? "new"} open={formOpen} patientId={patientId} diagnoses={diagnoses} prescription={editing} onClose={() => { setFormOpen(false); setEditing(null) }} />}

    <Dialog open={change !== null} onOpenChange={(open) => { if (!open) { setChange(null); setReason("") } }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isDraftDiscard ? "Abandonner le brouillon" : change?.status === "PAUSED" ? "Mettre le traitement en pause" : change?.status === "CANCELLED" ? "Arrêter le traitement" : "Reprendre le traitement"}</DialogTitle>
          <DialogDescription>{isDraftDiscard ? "Le brouillon n’a jamais été visible du patient. Il reste dans l’historique de l’équipe, marqué « abandonné »." : change?.status === "CANCELLED" ? "Un traitement arrêté ne peut plus être modifié ni repris : il faudra créer une nouvelle ordonnance." : "Le patient verra le changement à sa prochaine synchronisation."}</DialogDescription>
        </DialogHeader>
        {needsReason && <label className="grid gap-1.5 text-sm"><span className="font-medium">Motif *</span><textarea className="min-h-20 rounded-lg border bg-background px-3 py-2" maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} /></label>}
        <DialogFooter><Button variant="outline" onClick={() => { setChange(null); setReason("") }}>Annuler</Button><Button variant={change?.status === "CANCELLED" ? "destructive" : "default"} disabled={setStatus.isPending || (needsReason && reason.trim().length < 3)} onClick={() => void applyStatus()}>Confirmer</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
}
