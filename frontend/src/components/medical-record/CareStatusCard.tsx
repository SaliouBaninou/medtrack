import { useState, type FormEvent } from "react"
import { AlertTriangle, IdCard, Loader2, Pencil } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { CARE_STATUSES, careStatusLabel, leavesCare, useCareStatus, useSetCareStatus, useSetFileNumber, type CareStatus, type CareStatusResponse } from "@/hooks/use-care-status"

const errorText = (error: unknown) => error instanceof Error ? error.message : "Réessayez."
const date = (value: string | null | undefined) => value ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${value.slice(0, 10)}T12:00:00Z`)) : "—"
const todayIso = () => new Date().toISOString().slice(0, 10)
const select = "h-9 rounded-lg border bg-background px-2"

/** Badge de statut de suivi (neutre pour le suivi actif, alerte pour perdu de vue, discret pour les sorties). */
export function CareStatusBadge({ status }: { status: string | null | undefined }) {
  if (!status) return null
  const variant = status === "ACTIVE" ? "secondary" : status === "LOST_TO_FOLLOW_UP" ? "destructive" : "outline"
  return <Badge variant={variant}>{careStatusLabel(status)}</Badge>
}

/** Identifiant et statut de suivi (vue d'ensemble du dossier). Écriture réservée au médecin traitant. */
export function CareStatusCard({ patientId, readOnly, recordNumber }: { patientId: string; readOnly: boolean; recordNumber: string | null }) {
  const query = useCareStatus(patientId)
  const [mode, setMode] = useState<"status" | "file" | null>(null)
  if (query.isLoading) return <Skeleton className="h-40 w-full" />
  if (query.isError || !query.data) return <Card><CardContent className="p-6 text-sm text-destructive">{errorText(query.error)}</CardContent></Card>
  const data = query.data

  return <Card><CardHeader className="flex flex-row items-center justify-between gap-3"><CardTitle className="flex items-center gap-2"><IdCard className="size-5" />Identifiant et statut de suivi</CardTitle>
    {!readOnly && mode === null && <div className="flex gap-1"><Button size="sm" variant="ghost" onClick={() => setMode("file")}><Pencil className="mr-1.5 size-3.5" />N° de dossier</Button><Button size="sm" variant="outline" onClick={() => setMode("status")}>Changer le statut</Button></div>}
  </CardHeader><CardContent className="space-y-4 text-sm">
    {data.ltfuSuggestion && <p className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/30 dark:text-amber-100"><AlertTriangle className="mt-0.5 size-4 shrink-0" />Aucun contact depuis le rendez-vous manqué du {date(data.ltfuSuggestion.missedAt)} ({data.ltfuSuggestion.days} jours). Selon la définition OMS (plus de 28 jours), ce patient pourrait être perdu de vue. Le statut n’est pas modifié automatiquement : à vous de décider après tentative de contact.</p>}
    <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <div><dt className="text-muted-foreground">Code MedTrack</dt><dd className="mt-1 font-mono font-semibold">{data.code}</dd></div>
      <div><dt className="text-muted-foreground">N° de dossier de l’établissement</dt><dd className="mt-1 font-medium">{data.fileNumber ?? "Non renseigné"}</dd></div>
      <div><dt className="text-muted-foreground">Statut de suivi</dt><dd className="mt-1"><CareStatusBadge status={data.careStatus} />{data.careStatusSince && <span className="ml-2 text-xs text-muted-foreground">depuis le {date(data.careStatusSince)}</span>}</dd></div>
      <div><dt className="text-muted-foreground">Dossier médical</dt><dd className="mt-1 font-mono text-xs">{recordNumber ?? "Non initialisé"}</dd></div>
    </dl>
    {mode === "file" && <FileNumberForm patientId={patientId} current={data.fileNumber} onDone={() => setMode(null)} />}
    {mode === "status" && <StatusForm patientId={patientId} data={data} onDone={() => setMode(null)} />}
    {data.history.length > 0 && <details className="rounded-lg border p-3"><summary className="cursor-pointer font-medium">Historique des statuts ({data.history.length})</summary>
      <ul className="mt-3 space-y-2">{data.history.map((event) => <li key={event.id} className="border-l-2 border-teal-600 pl-3">
        <p className="font-medium">{careStatusLabel(event.previousStatus)} → {careStatusLabel(event.status)} · effet le {date(event.effectiveOn)}{event.correction && <Badge variant="outline" className="ml-2">Correction</Badge>}</p>
        <p className="text-muted-foreground">{event.reason}{event.details ? ` · ${event.details}` : ""}</p>
        <p className="text-xs text-muted-foreground">{event.actorName} · saisi le {new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(event.createdAt))}</p>
      </li>)}</ul>
    </details>}
  </CardContent></Card>
}

function FileNumberForm({ patientId, current, onDone }: { patientId: string; current: string | null; onDone: () => void }) {
  const save = useSetFileNumber(patientId)
  const [value, setValue] = useState(current ?? "")
  const [reason, setReason] = useState("")
  async function submit(event: FormEvent) {
    event.preventDefault()
    try { const result = await save.mutateAsync({ fileNumber: value.trim() || null, ...(current ? { reason: reason.trim() } : {}) }); toast.success(result.message); onDone() }
    catch (error) { toast.error("Enregistrement impossible", { description: errorText(error) }) }
  }
  return <form className="grid gap-3 rounded-lg border p-3 md:grid-cols-2" onSubmit={(event) => void submit(event)}>
    <label className="grid gap-1.5"><span className="font-medium">N° de dossier (papier, code TARV)</span><Input maxLength={50} value={value} onChange={(event) => setValue(event.target.value)} placeholder="Laisser vide pour retirer" /></label>
    {current && <label className="grid gap-1.5"><span className="font-medium">Motif de la modification *</span><Input required minLength={3} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Ex. erreur de saisie" /></label>}
    <p className="text-xs text-muted-foreground md:col-span-2">Unique dans l’établissement. Le code MedTrack, lui, ne change jamais.</p>
    <div className="flex gap-2 md:col-span-2"><Button size="sm" type="submit" disabled={save.isPending || (current !== null && reason.trim().length < 3)}>{save.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}Enregistrer</Button><Button size="sm" type="button" variant="ghost" onClick={onDone}>Annuler</Button></div>
  </form>
}

const EFFECTS: Partial<Record<CareStatus, string>> = {
  TRANSFERRED_OUT: "Les prises et rappels futurs sont arrêtés et les rendez-vous à venir annulés. Le dossier reste consultable.",
  STOPPED: "Les prises et rappels futurs sont arrêtés et les rendez-vous à venir annulés. Le dossier reste consultable.",
  DECEASED: "Les prises et rappels futurs sont arrêtés, les rendez-vous à venir annulés et l’accès du patient à l’application est suspendu. Le dossier est conservé.",
  LOST_TO_FOLLOW_UP: "Le traitement, les rappels et les rendez-vous restent en place pour faciliter le retour du patient.",
}

function StatusForm({ patientId, data, onDone }: { patientId: string; data: CareStatusResponse; onDone: () => void }) {
  const save = useSetCareStatus(patientId)
  const isDeceased = data.careStatus === "DECEASED"
  const choices = CARE_STATUSES.filter(([id]) => id !== data.careStatus && (!isDeceased || id === "ACTIVE"))
  const [form, setForm] = useState({ status: choices[0]?.[0] ?? "ACTIVE", effectiveOn: todayIso(), reason: "", details: "" })
  const set = (key: keyof typeof form, value: string) => setForm((state) => ({ ...state, [key]: value }))
  const next = form.status as CareStatus
  const confirmNeeded = leavesCare(next)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (confirmNeeded && !window.confirm(`Confirmer le statut « ${careStatusLabel(next)} » ? ${EFFECTS[next] ?? ""}`)) return
    try {
      const result = await save.mutateAsync({ status: next, effectiveOn: form.effectiveOn, reason: form.reason.trim(), details: form.details.trim() || null, correction: isDeceased })
      toast.success(result.message); onDone()
    } catch (error) { toast.error("Changement impossible", { description: errorText(error) }) }
  }

  const detailsLabel = next === "TRANSFERRED_OUT" ? "Établissement de destination *" : next === "DECEASED" ? "Circonstances (facultatif)" : "Précisions (facultatif)"
  return <form className="grid gap-3 rounded-lg border p-3 md:grid-cols-3" onSubmit={(event) => void submit(event)}>
    {isDeceased && <p className="rounded-lg bg-muted p-2 text-xs md:col-span-3">Le patient est déclaré décédé. Le seul changement possible est l’annulation d’un décès saisi par erreur ; elle sera tracée comme correction.</p>}
    <label className="grid gap-1.5"><span className="font-medium">Nouveau statut *</span><select className={select} value={form.status} onChange={(event) => set("status", event.target.value)}>{choices.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
    <label className="grid gap-1.5"><span className="font-medium">{next === "DECEASED" ? "Date du décès *" : "Date d’effet *"}</span><Input type="date" required max={todayIso()} min={isDeceased ? undefined : data.careStatusSince ?? undefined} value={form.effectiveOn} onChange={(event) => set("effectiveOn", event.target.value)} /></label>
    <label className="grid gap-1.5"><span className="font-medium">{detailsLabel}</span><Input required={next === "TRANSFERRED_OUT"} maxLength={500} value={form.details} onChange={(event) => set("details", event.target.value)} /></label>
    <label className="grid gap-1.5 md:col-span-3"><span className="font-medium">Motif *</span><Input required minLength={3} maxLength={1000} value={form.reason} onChange={(event) => set("reason", event.target.value)} placeholder={isDeceased ? "Ex. décès saisi sur le mauvais dossier" : "Ex. déménagement à Port-Gentil, retour après relance téléphonique"} /></label>
    {EFFECTS[next] && <p className="text-xs text-muted-foreground md:col-span-3">{EFFECTS[next]}{leavesCare(next) && " Réversible : le retour en suivi actif replanifie les prises des ordonnances actives (les rendez-vous annulés sont à replanifier)."}</p>}
    <div className="flex gap-2 md:col-span-3"><Button size="sm" type="submit" disabled={save.isPending || form.reason.trim().length < 3 || !choices.length}>{save.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}Enregistrer</Button><Button size="sm" type="button" variant="ghost" onClick={onDone}>Annuler</Button></div>
  </form>
}
