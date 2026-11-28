import { useState } from "react"
import { ChevronLeft, ChevronRight, Loader2, ShieldAlert, ShieldCheck } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import {
  auditActionLabels, auditEntityLabels, auditReasonLabels, roleLabels, useAuditLogs, type AuditLogEntry, type AuditOutcome,
} from "@/hooks/use-audit"

const dateTime = (value: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "medium" }).format(new Date(value))
const ALL = "ALL"

/** Ce que l'action visait : le patient s'il est connu, sinon l'objet, sinon la route appelée. */
function target(entry: AuditLogEntry) {
  const entity = auditEntityLabels[entry.entityType]
  if (entry.patientName) return <><span className="font-medium">{entry.patientName}</span>{entity && <span className="text-muted-foreground"> · {entity}</span>}</>
  if (entity) return <span>{entity}{entry.metadata?.email ? <span className="text-muted-foreground"> · {entry.metadata.email}</span> : null}</span>
  return <code className="text-xs text-muted-foreground">{entry.metadata?.route ?? entry.entityType}</code>
}

function actor(entry: AuditLogEntry) {
  if (!entry.actorName) return <span className="text-muted-foreground">{entry.action === "SIGN_IN" ? "Non connecté" : "Système"}</span>
  const roles = String(entry.actorRole ?? "").split(",").map((role) => roleLabels[role.trim()] ?? role.trim()).filter(Boolean).join(", ")
  return <><p className="font-medium">{entry.actorName}</p><p className="text-xs text-muted-foreground">{roles || entry.actorEmail}</p></>
}

/** Journal d'audit de l'établissement (F32) : toutes les actions sensibles, réussies ou refusées. */
export default function AuditLog() {
  const [outcome, setOutcome] = useState<AuditOutcome | typeof ALL>(ALL)
  const [action, setAction] = useState<string>(ALL)
  const [page, setPage] = useState(1)
  const query = useAuditLogs({ page, ...(outcome !== ALL ? { outcome } : {}), ...(action !== ALL ? { action } : {}) })
  const data = query.data
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1

  return <main className="space-y-6 px-4 py-6 md:px-8 lg:px-10">
    <header>
      <p className="text-sm font-medium text-teal-700 dark:text-teal-300">Sécurité et conformité</p>
      <h1 className="mt-1 text-2xl font-extrabold tracking-tight md:text-3xl">Journal d’audit</h1>
      <p className="mt-2 max-w-3xl text-sm text-muted-foreground">Chaque consultation de données patient par un professionnel, chaque modification, connexion, export et changement de consentement est tracé, ainsi que chaque accès refusé. Le journal ne peut être ni modifié ni supprimé.</p>
    </header>

    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <CardTitle className="text-base">Événements</CardTitle>
          <CardDescription>{data ? `${data.total.toLocaleString("fr-FR")} entrée${data.total > 1 ? "s" : ""}` : "Chargement…"}{query.isFetching && data ? <Loader2 className="ml-2 inline size-3 animate-spin" /> : null}</CardDescription>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select value={outcome} onValueChange={(value) => { setOutcome((value ?? ALL) as AuditOutcome | typeof ALL); setPage(1) }}>
            <SelectTrigger className="w-44" aria-label="Résultat"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Tous les résultats</SelectItem>
              <SelectItem value="DENIED">Refusés uniquement</SelectItem>
              <SelectItem value="SUCCESS">Réussis uniquement</SelectItem>
            </SelectContent>
          </Select>
          <Select value={action} onValueChange={(value) => { setAction(value ?? ALL); setPage(1) }}>
            <SelectTrigger className="w-52" aria-label="Action"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Toutes les actions</SelectItem>
              {Object.entries(auditActionLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      {query.isLoading ? <CardContent><Skeleton className="h-64 w-full" /></CardContent>
        : query.isError ? <CardContent className="text-sm text-destructive">{query.error instanceof Error ? query.error.message : "Impossible de charger le journal."}</CardContent>
          : !data?.logs.length ? <CardContent className="py-10 text-center text-sm text-muted-foreground">Aucune entrée pour ces filtres.</CardContent>
            : <>
              <div className="overflow-x-auto"><Table>
                <TableHeader><TableRow>
                  <TableHead className="pl-6">Date</TableHead><TableHead>Utilisateur</TableHead><TableHead>Action</TableHead><TableHead>Cible</TableHead><TableHead>Résultat</TableHead><TableHead className="pr-6">IP</TableHead>
                </TableRow></TableHeader>
                <TableBody>{data.logs.map((entry) => <TableRow key={entry.id} className={entry.outcome === "DENIED" ? "bg-rose-50/60 dark:bg-rose-950/20" : undefined}>
                  <TableCell className="whitespace-nowrap pl-6 text-sm tabular-nums">{dateTime(entry.createdAt)}</TableCell>
                  <TableCell className="text-sm">{actor(entry)}</TableCell>
                  <TableCell className="text-sm">{auditActionLabels[entry.action] ?? entry.action}</TableCell>
                  <TableCell className="max-w-72 text-sm">{target(entry)}</TableCell>
                  <TableCell>{entry.outcome === "DENIED"
                    ? <Badge variant="outline" className="border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"><ShieldAlert className="mr-1 size-3" />Refusé{entry.reason ? ` · ${auditReasonLabels[entry.reason] ?? entry.reason}` : ""}</Badge>
                    : <Badge variant="outline" className="border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-900 dark:bg-teal-950/40 dark:text-teal-300"><ShieldCheck className="mr-1 size-3" />Réussi</Badge>}</TableCell>
                  <TableCell className="pr-6 text-xs text-muted-foreground tabular-nums">{entry.ip ?? "—"}</TableCell>
                </TableRow>)}</TableBody>
              </Table></div>
              <div className="flex items-center justify-between border-t px-6 py-3 text-sm">
                <span className="text-muted-foreground">Page {page} sur {pages}</span>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}><ChevronLeft className="size-4" />Précédente</Button>
                  <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => setPage((value) => value + 1)}>Suivante<ChevronRight className="size-4" /></Button>
                </div>
              </div>
            </>}
    </Card>
  </main>
}
