import { Link } from "react-router"
import { Activity, BellRing, CalendarClock, ClipboardList, FilePenLine, Microscope, Pill, ShieldCheck, UserX, UsersRound, Waypoints } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { AdherenceBar, AlertItem } from "@/components/monitoring/AlertItem"
import { percent, severityLabels, severityStyles, sideEffectSeverityLabels, useDoctorDashboard, type DashboardPatient, type LineStatistics } from "@/hooks/use-monitoring"
import { viralLoadLabels, viralLoadStyles, type VirologyStatistics } from "@/hooks/use-hiv-labs"
import { lineBadgeClass, lineChangeReasonLabels, type LineChangeReason } from "@/hooks/use-prescriptions"

const relative = (value: string | null) => {
  if (!value) return "Jamais"
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60_000)
  if (minutes < 60) return `il y a ${Math.max(1, minutes)} min`
  if (minutes < 48 * 60) return `il y a ${Math.round(minutes / 60)} h`
  return `il y a ${Math.round(minutes / 1440)} j`
}

/** Tableau de bord du médecin (F24) : alertes à traiter, effets indésirables déclarés, patients à risque en premier. */
export default function DoctorHome() {
  const query = useDoctorDashboard()
  const data = query.data

  return <main className="space-y-6 px-4 py-6 md:px-8 lg:px-10">
    <header>
      <p className="text-sm font-medium text-teal-700 dark:text-teal-300">Suivi médical</p>
      <h1 className="mt-1 text-2xl font-extrabold tracking-tight md:text-3xl">Tableau de bord</h1>
      <p className="mt-2 text-sm text-muted-foreground">L’observance de vos patients et ce qui demande votre attention. Mise à jour automatique toutes les minutes.</p>
    </header>

    {query.isLoading ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">{[0, 1, 2, 3, 4].map((index) => <Skeleton key={index} className="h-28" />)}</div>
      : query.isError || !data ? <Card><CardContent className="p-8 text-center text-sm text-destructive">Impossible de charger le tableau de bord.</CardContent></Card>
        : <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <Kpi icon={<UsersRound className="size-5" />} label="Patients suivis" value={String(data.kpis.patients)} hint={`${data.kpis.treated} avec un traitement en cours${data.outOfCare ? ` · ${data.outOfCare} sorti${data.outOfCare > 1 ? "s" : ""} du suivi (non compté${data.outOfCare > 1 ? "s" : ""})` : ""}`} />
            <Kpi icon={<Activity className="size-5" />} label="Observance moyenne (7 j)" value={percent(data.kpis.adherence7)} hint="Prises effectuées / prises prévues" tone={data.kpis.adherence7 === null ? "neutral" : data.kpis.adherence7 >= 0.8 ? "good" : data.kpis.adherence7 >= 0.5 ? "warn" : "bad"} />
            <Kpi icon={<BellRing className="size-5" />} label="Alertes actives" value={String(data.kpis.activeAlerts)} hint={data.kpis.highAlerts ? `dont ${data.kpis.highAlerts} grave${data.kpis.highAlerts > 1 ? "s" : ""}` : "Aucune alerte grave"} tone={data.kpis.highAlerts ? "bad" : data.kpis.activeAlerts ? "warn" : "good"} />
            <Kpi icon={<Pill className="size-5" />} label="Effets indésirables à examiner" value={String(data.kpis.newSideEffects)} hint="Déclarés par vos patients" tone={data.kpis.newSideEffects ? "warn" : "good"} />
            {data.kpis.appointments && <Link to="/medecin/rendez-vous" className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Kpi icon={<CalendarClock className="size-5" />} label="Rendez-vous (7 j)" value={String(data.kpis.appointments.upcoming7)} hint={data.kpis.appointments.toClose || data.kpis.appointments.missed30 ? `${data.kpis.appointments.toClose} à clôturer · ${data.kpis.appointments.missed30} manqué${data.kpis.appointments.missed30 > 1 ? "s" : ""} (30 j)` : "Aucun à clôturer ni manqué"} tone={data.kpis.appointments.toClose || data.kpis.appointments.missed30 ? "warn" : "good"} /></Link>}
          </section>

          {((data.drafts?.length ?? 0) > 0 || (data.ltfu?.length ?? 0) > 0) && <section className="grid gap-5 xl:grid-cols-2">
            {(data.drafts?.length ?? 0) > 0 && <Card>
              <CardHeader><CardTitle className="flex items-center gap-2 text-base"><FilePenLine className="size-4" />Ordonnances à valider ({data.drafts!.length})</CardTitle><CardDescription>Brouillons non visibles du patient : aucune prise n’est planifiée avant validation.</CardDescription></CardHeader>
              <CardContent className="space-y-2">{data.drafts!.map((draft) => <Link key={draft.id} to={`/medecin/patients/${draft.patientId}/dossier?section=treatments`} className="flex items-center justify-between gap-2 rounded-xl border p-3 text-sm transition-colors hover:bg-muted/50"><span className="font-medium">{draft.patientName}</span><span className="text-xs text-muted-foreground">{draft.renewedFromId ? "Renouvellement · " : ""}{relative(draft.createdAt)}</span></Link>)}</CardContent>
            </Card>}
            {(data.ltfu?.length ?? 0) > 0 && <Card>
              <CardHeader><CardTitle className="flex items-center gap-2 text-base"><UserX className="size-4" />Perdus de vue possibles ({data.ltfu!.length})</CardTitle><CardDescription>Rendez-vous manqué depuis plus de 28 jours, sans contact (définition OMS). Le statut n’est jamais changé automatiquement.</CardDescription></CardHeader>
              <CardContent className="space-y-2">{data.ltfu!.map((item) => <Link key={item.patientId} to={`/medecin/patients/${item.patientId}/dossier`} className="flex items-center justify-between gap-2 rounded-xl border p-3 text-sm transition-colors hover:bg-muted/50"><span className="font-medium">{item.patientName}</span><Badge variant="outline" className="border-amber-300 text-amber-800 dark:text-amber-200">{item.days} jours</Badge></Link>)}</CardContent>
            </Card>}
          </section>}

          <section className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2 text-base"><BellRing className="size-4" />Alertes à traiter</CardTitle><CardDescription>Les plus graves d’abord. Une alerte n’est pas répétée tant qu’elle reste active.</CardDescription></CardHeader>
              <CardContent className="space-y-3">
                {data.alerts.length ? data.alerts.map((alert) => <AlertItem key={alert.id} alert={alert} showPatient />)
                  : <Empty icon={<ShieldCheck className="size-6" />} text="Aucune alerte active. Vos patients suivent leur traitement." />}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Pill className="size-4" />Effets indésirables déclarés</CardTitle><CardDescription>À examiner depuis le dossier du patient, onglet « Observance ».</CardDescription></CardHeader>
              <CardContent className="space-y-3">
                {data.sideEffects.length ? data.sideEffects.map((report) => <Link key={report.id} to={`/medecin/patients/${report.patientId}/dossier?section=adherence`} className="block rounded-xl border p-3 transition-colors hover:bg-muted/50">
                  <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{report.patientName}</span><Badge variant="outline" className={report.severity === "SEVERE" ? severityStyles.HIGH : report.severity === "MODERATE" ? severityStyles.MEDIUM : severityStyles.LOW}>{sideEffectSeverityLabels[report.severity]}</Badge></div>
                  <p className="mt-1 line-clamp-2 text-sm">{report.description}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{report.medicationName ?? "Médicament non précisé"} · {relative(report.createdAt)}</p>
                </Link>)
                  : <Empty icon={<ShieldCheck className="size-6" />} text="Aucune déclaration en attente." />}
              </CardContent>
            </Card>
          </section>

          <div className="grid gap-5 xl:grid-cols-2"><ArvLinesCard lines={data.lines} /><VirologyCard stats={data.virology} /></div>

          <Card className="overflow-hidden">
            <CardHeader><CardTitle className="flex items-center gap-2 text-base"><ClipboardList className="size-4" />Mes patients</CardTitle><CardDescription>Classés par risque : alertes les plus graves, puis observance la plus basse.</CardDescription></CardHeader>
            {data.patients.length ? <div className="overflow-x-auto"><Table>
              <TableHeader><TableRow><TableHead className="pl-6">Patient</TableHead><TableHead>Observance 7 j</TableHead><TableHead>30 j</TableHead><TableHead>Ligne ARV</TableHead><TableHead>Charge virale</TableHead><TableHead>Traitements</TableHead><TableHead>Alertes</TableHead><TableHead className="pr-6">Dernière réponse</TableHead></TableRow></TableHeader>
              <TableBody>{data.patients.map((patient) => <TableRow key={patient.id}>
                <TableCell className="pl-6"><Link to={`/medecin/patients/${patient.id}/dossier?section=adherence`} className="font-medium hover:underline">{patient.name}</Link><p className="text-xs text-muted-foreground">{patient.email}</p></TableCell>
                <TableCell><AdherenceBar rate={patient.adherence7} evaluated={patient.evaluated7} /></TableCell>
                <TableCell className="text-sm tabular-nums">{percent(patient.adherence30)}</TableCell>
                <TableCell>{patient.arvLine ? <Badge variant="outline" className={lineBadgeClass(patient.arvLine)}>Ligne {patient.arvLine}</Badge> : <span className="text-sm text-muted-foreground">—</span>}</TableCell>
                <TableCell><ViralLoadCell patient={patient} /></TableCell>
                <TableCell className="text-sm">{patient.activeTreatments ? `${patient.activeTreatments} en cours` : <span className="text-muted-foreground">Aucun</span>}</TableCell>
                <TableCell>{patient.highestSeverity ? <Badge variant="outline" className={severityStyles[patient.highestSeverity]}>{patient.activeAlerts} · {severityLabels[patient.highestSeverity]}</Badge> : <span className="text-sm text-muted-foreground">—</span>}</TableCell>
                <TableCell className="pr-6 text-sm text-muted-foreground">{relative(patient.lastResponseAt)}</TableCell>
              </TableRow>)}</TableBody>
            </Table></div> : <CardContent><Empty icon={<UsersRound className="size-6" />} text="Aucun patient ne vous est encore associé. Invitez un patient depuis la page Patients." /></CardContent>}
          </Card>
        </>}
  </main>
}

/** Lignes ARV des patients suivis (F27) : répartition, patients ayant changé de ligne et causes des changements. */
function ArvLinesCard({ lines }: { lines: LineStatistics }) {
  const total = lines.patientsOnArv
  const share = (value: number) => total ? `${Math.round((value / total) * 100)} %` : "—"
  const segments = ([1, 2, 3] as const).map((line) => ({ line, count: lines.byLine[String(line) as "1" | "2" | "3"] ?? 0 }))
  const colors = { 1: "bg-teal-600", 2: "bg-amber-500", 3: "bg-rose-600" } as const
  return <Card>
    <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Waypoints className="size-4" />Lignes thérapeutiques ARV</CardTitle><CardDescription>Ligne en vigueur de vos patients sous antirétroviraux et causes des changements de ligne.</CardDescription></CardHeader>
    <CardContent>
      {!total ? <Empty icon={<Waypoints className="size-6" />} text="Aucun patient sous ARV avec une ligne enregistrée. La ligne est demandée dès qu’une ordonnance contient un antirétroviral." />
        : <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
          <div className="space-y-3">
            <div className="flex h-3 overflow-hidden rounded-full bg-muted" role="img" aria-label={segments.map((item) => `Ligne ${item.line} : ${item.count}`).join(", ")}>
              {segments.map((item) => item.count ? <div key={item.line} className={colors[item.line]} style={{ width: `${(item.count / total) * 100}%` }} /> : null)}
            </div>
            <div className="grid grid-cols-3 gap-3">
              {segments.map((item) => <div key={item.line} className="rounded-lg border p-3">
                <Badge variant="outline" className={lineBadgeClass(item.line)}>Ligne {item.line}</Badge>
                <p className="mt-2 text-2xl font-extrabold tabular-nums">{share(item.count)}</p>
                <p className="text-xs text-muted-foreground">{item.count} patient{item.count > 1 ? "s" : ""}</p>
              </div>)}
            </div>
            <p className="text-sm"><span className="font-semibold tabular-nums">{share(lines.changedPatients)}</span> <span className="text-muted-foreground">des patients sous ARV ont changé de ligne ({lines.changedPatients} sur {total}).</span></p>
          </div>
          <div>
            <p className="mb-2 text-sm font-medium">Causes des changements de ligne</p>
            {lines.reasons.length ? <ul className="space-y-2">{lines.reasons.map((item) => {
              const max = lines.reasons[0]!.count
              return <li key={item.reason} className="flex items-center gap-3 text-sm"><span className="w-44 shrink-0">{lineChangeReasonLabels[item.reason as LineChangeReason] ?? item.reason}</span><div className="h-2 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-amber-500" style={{ width: `${(item.count / max) * 100}%` }} /></div><span className="w-6 text-right font-semibold tabular-nums">{item.count}</span></li>
            })}</ul> : <p className="text-sm text-muted-foreground">Aucun changement de ligne enregistré.</p>}
          </div>
        </div>}
    </CardContent>
  </Card>
}

/** Suivi virologique des patients sous ARV : charge virale de moins de 12 mois, suppression (≤ 1000 copies/mL), retards et échecs. */
function VirologyCard({ stats }: { stats: VirologyStatistics }) {
  const pct = (value: number, total: number) => total ? `${Math.round((value / total) * 100)} %` : "—"
  return <Card>
    <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Microscope className="size-4" />Suivi virologique</CardTitle><CardDescription>Patients sous ARV : charge virale de moins de 12 mois et part de charges virales supprimées (objectif national 95 %).</CardDescription></CardHeader>
    <CardContent>{!stats.onArv ? <Empty icon={<Microscope className="size-6" />} text="Aucun patient sous ARV pour l’instant." />
      : <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Charge virale de moins de 12 mois</p><p className="mt-1 text-2xl font-extrabold tabular-nums">{pct(stats.withRecentViralLoad, stats.onArv)}</p><p className="text-xs text-muted-foreground">{stats.withRecentViralLoad} sur {stats.onArv} patients sous ARV</p></div>
        <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Charge virale supprimée (≤ 1000)</p><p className="mt-1 text-2xl font-extrabold tabular-nums text-teal-700 dark:text-teal-300">{pct(stats.suppressed, stats.withRecentViralLoad)}</p><p className="text-xs text-muted-foreground">dont {stats.undetectable} indétectable{stats.undetectable > 1 ? "s" : ""}, parmi {stats.withRecentViralLoad} testé{stats.withRecentViralLoad > 1 ? "s" : ""}</p></div>
        <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Charge virale en retard</p><p className={`mt-1 text-2xl font-extrabold tabular-nums ${stats.overdue ? "text-amber-600" : ""}`}>{stats.overdue}</p><p className="text-xs text-muted-foreground">selon le calendrier 6 mois / 12 mois</p></div>
        <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Échecs suspectés · CD4 &lt; 200</p><p className={`mt-1 text-2xl font-extrabold tabular-nums ${stats.failureSuspected || stats.advancedDisease ? "text-rose-600" : ""}`}>{stats.failureSuspected} · {stats.advancedDisease}</p><p className="text-xs text-muted-foreground">à revoir en priorité</p></div>
      </div>}
    </CardContent>
  </Card>
}

function ViralLoadCell({ patient }: { patient: DashboardPatient }) {
  const vl = patient.viralLoad
  if (!vl?.status) return vl?.overdue ? <Badge variant="outline" className="text-amber-700">À faire</Badge> : <span className="text-sm text-muted-foreground">—</span>
  return <div className="flex flex-wrap items-center gap-1">
    <Badge variant="outline" className={viralLoadStyles[vl.status]}>{vl.failureSuspected ? "Échec suspecté" : viralLoadLabels[vl.status]}</Badge>
    {vl.overdue && <Badge variant="outline" className="text-amber-700">En retard</Badge>}
  </div>
}

const toneStyles = { good: "text-teal-700 dark:text-teal-300", warn: "text-amber-600 dark:text-amber-300", bad: "text-rose-600 dark:text-rose-300", neutral: "text-foreground" } as const

function Kpi({ icon, label, value, hint, tone = "neutral" }: { icon: React.ReactNode; label: string; value: string; hint: string; tone?: keyof typeof toneStyles }) {
  return <Card><CardContent className="p-5">
    <div className="flex items-center gap-2 text-sm text-muted-foreground">{icon}{label}</div>
    <p className={`mt-2 text-3xl font-extrabold tabular-nums ${toneStyles[tone]}`}>{value}</p>
    <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
  </CardContent></Card>
}

function Empty({ icon, text }: { icon: React.ReactNode; text: string }) {
  return <div className="flex flex-col items-center rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground"><span className="mb-2 text-teal-600">{icon}</span>{text}</div>
}
