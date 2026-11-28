import { AlertTriangle, Info, ShieldAlert, ShieldCheck } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import type { SafetyFinding, SafetyReport } from "@/hooks/use-prescriptions"

const severityLabels: Record<string, string> = {
  CONTRAINDICATED: "Contre-indiqué",
  ALLERGY: "Allergie",
  NOT_RECOMMENDED: "Déconseillé",
  DUPLICATE: "Doublon",
  PRECAUTION: "Précaution d’emploi",
  CONSIDER: "À prendre en compte",
  INSUFFICIENT_DATA: "Données insuffisantes",
  CHECK: "À vérifier",
}
const kindLabels: Record<SafetyFinding["kind"], string> = { INTERACTION: "Interaction", DUPLICATE: "Doublon", ALLERGY: "Allergie", CONTRAINDICATION: "Contre-indication", PRECAUTION: "Précaution" }

function reviewLabel(status: string) {
  if (status === "SYSTEM") return null
  if (status === "PENDING_REVIEW") return "Information en attente de revue"
  if (status === "SUSPECTED") return "Allergie signalée, non confirmée"
  if (status === "CONFIRMED") return "Allergie confirmée"
  if (status === "VALIDATED" || status === "ACTIVE") return "Information validée"
  return `Statut : ${status}`
}

type Props = {
  report: SafetyReport
  /** Clés des alertes bloquantes cochées par le médecin. */
  acknowledged?: Set<string>
  onToggle?: (key: string) => void
}

/** Alertes du contrôle à la prescription (F38). Les alertes bloquantes doivent être cochées une à une. */
export function SafetyFindings({ report, acknowledged, onToggle }: Props) {
  return <div className="space-y-3">
    {report.findings.length === 0
      ? <div className="flex items-start gap-3 rounded-lg border border-emerald-300/60 bg-emerald-50/60 p-3 text-sm dark:bg-emerald-950/20"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-700" /><p>Aucune alerte trouvée dans la base pour ces médicaments, les traitements en cours et les allergies connues du patient.</p></div>
      : report.findings.map((finding) => {
        const blocking = finding.requiresJustification
        const review = reviewLabel(finding.reviewStatus)
        return <article key={finding.key} className={`rounded-lg border p-3 text-sm ${blocking ? "border-rose-300/70 bg-rose-50/50 dark:bg-rose-950/20" : "border-amber-300/60 bg-amber-50/40 dark:bg-amber-950/10"}`}>
          <div className="flex flex-wrap items-center gap-2">
            {blocking ? <ShieldAlert className="size-4 text-rose-700" /> : <AlertTriangle className="size-4 text-amber-700" />}
            <span className="font-semibold">{kindLabels[finding.kind]} — {severityLabels[finding.severity] ?? finding.severity}</span>
            {finding.withCurrentTreatment && <Badge variant="outline">avec un traitement en cours</Badge>}
            {review && <Badge variant={finding.reviewStatus === "PENDING_REVIEW" || finding.reviewStatus === "SUSPECTED" ? "outline" : "secondary"}>{review}</Badge>}
          </div>
          <p className="mt-1.5 font-medium">{finding.medications.join(" + ")}{finding.substances.length > 0 && <span className="font-normal text-muted-foreground"> ({finding.substances.join(", ")})</span>}</p>
          {finding.description && <p className="mt-1">{finding.description}</p>}
          {finding.recommendation && <p className="mt-1"><span className="font-medium">Recommandation : </span>{finding.recommendation}</p>}
          {finding.source && <p className="mt-1 text-xs text-muted-foreground">Source : {finding.source.name}{finding.source.publisher ? ` (${finding.source.publisher})` : ""}{finding.source.reference ? ` — ${finding.source.reference}` : ""}</p>}
          {blocking && onToggle && <label className="mt-2 flex items-center gap-2 text-sm font-medium"><input type="checkbox" className="size-4" checked={acknowledged?.has(finding.key) ?? false} onChange={() => onToggle(finding.key)} />J’ai pris connaissance de cette alerte</label>}
        </article>
      })}
    {(report.medicationsWithoutIngredients.length > 0) && <p className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300"><Info className="mt-0.5 size-3.5 shrink-0" />Analyse incomplète : aucun principe actif renseigné pour {report.medicationsWithoutIngredients.join(", ")}.</p>}
    <p className="flex items-start gap-2 text-xs text-muted-foreground"><Info className="mt-0.5 size-3.5 shrink-0" />{report.disclaimer}</p>
  </div>
}
