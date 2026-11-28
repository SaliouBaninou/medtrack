import { useState } from "react"
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"
import { Activity, ChartBar, FlaskConical, Info, Leaf, Microscope, UsersRound, Waypoints } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { authClient } from "@/lib/auth-client"
import { PROVINCES, provinceLabels } from "@/lib/provinces"
import { MIN_DENOMINATOR, pct, useStatistics, type IntakeCategory, type Indicators, type Statistics as StatisticsData } from "@/hooks/use-statistics"

const monthLabel = (month: string) => new Intl.DateTimeFormat("fr-FR", { month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`))
const intakeLabels: Record<IntakeCategory, string> = { PLANT: "Plantes, tisanes", SELF_MEDICATION: "Automédication", SUPPLEMENT: "Compléments", ALCOHOL: "Alcool", OTHER: "Autre" }
const chartConfig = { rate: { label: "Observance (%)", color: "var(--chart-1)" } } satisfies ChartConfig

/** Statistiques agrégées (F27) : l'administrateur voit son établissement, le superadmin le pays, une province ou un établissement. */
export default function Statistics() {
  const { data: session } = authClient.useSession()
  const superadmin = String(session?.user.role ?? "").split(",").map((role) => role.trim()).includes("superadmin")
  const [province, setProvince] = useState("")
  const [etablissementId, setEtablissementId] = useState("")
  const query = useStatistics({ province: province || undefined, etablissementId: etablissementId || undefined })
  // Liste des établissements pour le filtre : celle de la vue nationale (mise en cache).
  const national = useStatistics()
  const options = superadmin ? (national.data?.byEtablissement ?? []).filter((item) => !province || item.province === province) : []
  const data = query.data

  const scopeLabel = !data ? "" : data.scope.level === "NATIONAL" ? "Tous les établissements" : data.scope.level === "PROVINCE" ? `Province : ${provinceLabels[data.scope.province!]}`
    : options.find((item) => item.key === data.scope.etablissementId)?.name ?? (superadmin ? "Établissement" : "Mon établissement")

  return <main className="space-y-5 px-4 py-6 md:px-8 lg:px-10">
    <header className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold"><ChartBar className="size-6 text-teal-700" />Statistiques</h1>
        <p className="text-sm text-muted-foreground">{scopeLabel} · données agrégées, sans aucune information individuelle.</p>
      </div>
      {superadmin && <div className="flex flex-wrap gap-2">
        <select aria-label="Province" className="h-9 rounded-lg border bg-background px-2 text-sm" value={province} onChange={(event) => { setProvince(event.target.value); setEtablissementId("") }}>
          <option value="">Toutes les provinces</option>
          {PROVINCES.map((code) => <option key={code} value={code}>{provinceLabels[code]}</option>)}
        </select>
        <select aria-label="Établissement" className="h-9 max-w-64 rounded-lg border bg-background px-2 text-sm" value={etablissementId} onChange={(event) => setEtablissementId(event.target.value)}>
          <option value="">Tous les établissements</option>
          {options.map((item) => <option key={item.key} value={item.key}>{item.name}</option>)}
        </select>
      </div>}
    </header>

    <p className="flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
      <Info className="mt-0.5 size-3.5 shrink-0" />
      Un pourcentage calculé sur moins de {MIN_DENOMINATOR} patients n’est pas affiché (« — ») : il serait peu fiable et pourrait permettre de reconnaître un patient. Les comptes supprimés ne sont pas comptés.
    </p>

    {query.isLoading ? <div className="grid gap-4 md:grid-cols-4">{Array.from({ length: 8 }, (_, index) => <Skeleton key={index} className="h-28" />)}</div>
      : query.isError || !data ? <Card><CardContent className="p-6 text-sm text-destructive">{query.error instanceof Error ? query.error.message : "Statistiques indisponibles."}</CardContent></Card>
        : <>
          <KpiGrid indicators={data.indicators} />
          {data.retention && <RetentionCard retention={data.retention} />}

          <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Activity className="size-4" />Observance mois par mois</CardTitle><CardDescription>Part des prises faites parmi les prises évaluées, 6 derniers mois.</CardDescription></CardHeader>
              <CardContent>{data.monthly.some((row) => row.rate !== null)
                ? <ChartContainer config={chartConfig} className="aspect-auto h-[240px] w-full">
                  <BarChart data={data.monthly.map((row) => ({ label: monthLabel(row.month), rate: row.rate === null ? null : Math.round(row.rate * 100) }))} margin={{ left: -16 }}>
                    <CartesianGrid vertical={false} />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} />
                    <YAxis domain={[0, 100]} tickLine={false} axisLine={false} />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Bar dataKey="rate" fill="var(--color-rate)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ChartContainer>
                : <p className="py-10 text-center text-sm text-muted-foreground">Pas encore assez de patients suivis ({MIN_DENOMINATOR} au moins par mois) pour afficher la tendance.</p>}
              </CardContent>
            </Card>
            <IntakesCard indicators={data.indicators} />
          </div>

          <LinesCard indicators={data.indicators} />

          {superadmin && data.byProvince.length > 0 && <ComparisonTable title="Par province" rows={data.byProvince.map((item) => ({ key: item.key, name: provinceLabels[item.key], indicators: item.indicators }))} />}
          {superadmin && data.byEtablissement.length > 0 && <ComparisonTable title="Par établissement" rows={data.byEtablissement.map((item) => ({ key: item.key, name: item.name, detail: [item.city, item.province ? provinceLabels[item.province] : null].filter(Boolean).join(" · "), indicators: item.indicators }))} />}
          {superadmin && data.etablissementsWithoutProvince.length > 0 && <p className="rounded-lg border border-amber-300/70 bg-amber-50/60 p-3 text-sm dark:bg-amber-950/30">
            {data.etablissementsWithoutProvince.length} établissement{data.etablissementsWithoutProvince.length > 1 ? "s n’ont" : " n’a"} pas de province : {data.etablissementsWithoutProvince.join(", ")}. Renseignez-la dans Établissements pour les statistiques régionales.
          </p>}
        </>}
  </main>
}

export function KpiGrid({ indicators: s }: { indicators: Indicators }) {
  const tone = (value: number | null, good: number, warn: number) => value === null ? "" : value >= good ? "text-teal-700 dark:text-teal-300" : value >= warn ? "text-amber-600" : "text-rose-600"
  const items = [
    { icon: <UsersRound className="size-4" />, label: "Patients suivis", value: String(s.patients), hint: `${s.lines.onArv} sous ARV · ${s.activeAlerts} alertes actives` },
    { icon: <Activity className="size-4" />, label: "Observance (30 jours)", value: pct(s.adherence.rate), hint: `${s.adherence.measuredPatients} patients avec des prises évaluées`, className: tone(s.adherence.rate, 0.8, 0.5) },
    { icon: <Activity className="size-4" />, label: "Bonne observance (≥ 80 %)", value: pct(s.adherence.goodAdherenceShare), hint: `${s.adherence.goodAdherence} patients`, className: tone(s.adherence.goodAdherenceShare, 0.8, 0.5) },
    { icon: <Microscope className="size-4" />, label: "Charge virale < 12 mois", value: pct(s.virology.testedShare), hint: `${s.virology.withRecentViralLoad} sur ${s.virology.onArv} sous ARV`, className: tone(s.virology.testedShare, 0.9, 0.6) },
    { icon: <Microscope className="size-4" />, label: "Charge virale supprimée", value: pct(s.virology.suppressedShare), hint: `objectif 95 % · ${s.virology.undetectable} indétectables`, className: tone(s.virology.suppressedShare, 0.95, 0.8) },
    { icon: <Microscope className="size-4" />, label: "À revoir", value: `${s.virology.failureSuspected} · ${s.virology.advancedDisease}`, hint: "échecs suspectés · CD4 < 200", className: s.virology.failureSuspected || s.virology.advancedDisease ? "text-rose-600" : "" },
    { icon: <Microscope className="size-4" />, label: "Charges virales en retard", value: String(s.virology.overdue), hint: "calendrier 6 mois / 12 mois", className: s.virology.overdue ? "text-amber-600" : "" },
    { icon: <FlaskConical className="size-4" />, label: "Effets indésirables (30 j)", value: String(s.sideEffects30), hint: "déclarés par les patients" },
  ]
  return <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
    {items.map((item) => <Card key={item.label}><CardContent className="p-5">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">{item.icon}{item.label}</div>
      <p className={`mt-2 text-3xl font-extrabold tabular-nums ${item.className ?? ""}`}>{item.value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{item.hint}</p>
    </CardContent></Card>)}
  </div>
}

export function LinesCard({ indicators: s }: { indicators: Indicators }) {
  const colors = { 1: "bg-teal-600", 2: "bg-amber-500", 3: "bg-rose-600" } as const
  return <Card>
    <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Waypoints className="size-4" />Lignes thérapeutiques ARV</CardTitle><CardDescription>{s.lines.onArv} patients sous ARV · {pct(s.lines.changedShare)} ont changé de ligne ({s.lines.changed}).</CardDescription></CardHeader>
    <CardContent className="grid gap-3 sm:grid-cols-3">
      {(["1", "2", "3"] as const).map((line) => <div key={line} className="rounded-lg border p-3">
        <div className="flex items-center gap-2"><span className={`size-2.5 rounded-full ${colors[line]}`} /><span className="text-sm font-medium">Ligne {line}</span></div>
        <p className="mt-1 text-2xl font-extrabold tabular-nums">{pct(s.lines.byLineShare[line])}</p>
        <p className="text-xs text-muted-foreground">{s.lines.byLine[line]} patient{s.lines.byLine[line] > 1 ? "s" : ""}</p>
      </div>)}
    </CardContent>
  </Card>
}

export function IntakesCard({ indicators: s }: { indicators: Indicators }) {
  const categories = Object.keys(intakeLabels) as IntakeCategory[]
  const max = Math.max(1, ...categories.map((key) => s.otherIntakes.byCategory[key]))
  return <Card>
    <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Leaf className="size-4" />Ce que les patients prennent en plus</CardTitle><CardDescription>{pct(s.otherIntakes.declaringShare)} des patients déclarent au moins une prise en cours ({s.otherIntakes.declaring}).</CardDescription></CardHeader>
    <CardContent><ul className="space-y-2">{categories.map((key) => <li key={key} className="flex items-center gap-3 text-sm">
      <span className="w-32 shrink-0">{intakeLabels[key]}</span>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-teal-600" style={{ width: `${(s.otherIntakes.byCategory[key] / max) * 100}%` }} /></div>
      <span className="w-8 text-right font-semibold tabular-nums">{s.otherIntakes.byCategory[key]}</span>
    </li>)}</ul></CardContent>
  </Card>
}

function ComparisonTable({ title, rows }: { title: string; rows: { key: string; name: string; detail?: string; indicators: Indicators }[] }) {
  return <Card className="overflow-hidden">
    <CardHeader><CardTitle className="text-base">{title}</CardTitle></CardHeader>
    <div className="overflow-x-auto"><Table>
      <TableHeader><TableRow>
        <TableHead className="pl-6">Nom</TableHead><TableHead>Patients</TableHead><TableHead>Sous ARV</TableHead><TableHead>Observance 30 j</TableHead>
        <TableHead>CV &lt; 12 mois</TableHead><TableHead>CV supprimée</TableHead><TableHead>Ligne 2-3</TableHead><TableHead className="pr-6">Alertes actives</TableHead>
      </TableRow></TableHeader>
      <TableBody>{rows.map(({ key, name, detail, indicators: s }) => <TableRow key={key}>
        <TableCell className="pl-6"><p className="font-medium">{name}</p>{detail && <p className="text-xs text-muted-foreground">{detail}</p>}</TableCell>
        <TableCell className="tabular-nums">{s.patients}</TableCell>
        <TableCell className="tabular-nums">{s.lines.onArv}</TableCell>
        <TableCell className="tabular-nums">{pct(s.adherence.rate)}</TableCell>
        <TableCell className="tabular-nums">{pct(s.virology.testedShare)}</TableCell>
        <TableCell className="tabular-nums">{pct(s.virology.suppressedShare)}</TableCell>
        <TableCell className="tabular-nums">{s.lines.onArv >= MIN_DENOMINATOR ? pct((s.lines.byLine["2"] + s.lines.byLine["3"]) / s.lines.onArv) : "—"}</TableCell>
        <TableCell className="pr-6">{s.activeAlerts ? <Badge variant="outline">{s.activeAlerts}</Badge> : <span className="text-muted-foreground">0</span>}</TableCell>
      </TableRow>)}</TableBody>
    </Table></div>
  </Card>
}

const RETENTION_ROWS: [keyof Extract<NonNullable<StatisticsData["retention"]>, { published: true }>["counts"], string][] = [
  ["ACTIVE", "Suivi actif"], ["LOST_TO_FOLLOW_UP", "Perdus de vue"], ["TRANSFERRED_OUT", "Transférés"], ["STOPPED", "Arrêt du suivi"], ["DECEASED", "Décès"],
]

/** Rétention en soins : où en sont les patients du périmètre. Les indicateurs ci-dessus ne portent que sur les patients suivis. */
export function RetentionCard({ retention }: { retention: NonNullable<StatisticsData["retention"]> }) {
  return <Card>
    <CardHeader><CardTitle className="flex items-center gap-2 text-base"><UsersRound className="size-4" />Rétention en soins</CardTitle><CardDescription>Statut de suivi des {retention.total} patients du périmètre. Les indicateurs d’observance et de virologie ne comptent que les patients suivis (actifs ou perdus de vue).</CardDescription></CardHeader>
    <CardContent>{retention.published
      ? <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-xl bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Retenus en soins</p><p className="text-2xl font-bold">{pct(retention.retainedShare)}</p><p className="text-xs text-muted-foreground">en suivi actif</p></div>
        {RETENTION_ROWS.map(([key, label]) => <div key={key} className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="text-2xl font-bold">{retention.counts[key]}</p></div>)}
      </div>
      : <p className="flex items-center gap-2 text-sm text-muted-foreground"><Info className="size-4" />Moins de {MIN_DENOMINATOR} patients : la répartition n’est pas publiée, pour ne pas permettre de reconnaître une personne.</p>}</CardContent>
  </Card>
}
