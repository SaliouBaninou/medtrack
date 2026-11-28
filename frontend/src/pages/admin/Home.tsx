import { Link } from "react-router"
import { ArrowRight, ChartBar, LayoutDashboard } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { authClient } from "@/lib/auth-client"
import { MIN_DENOMINATOR, useStatistics } from "@/hooks/use-statistics"
import { IntakesCard, KpiGrid, LinesCard } from "./Statistics"

/** Tableau de bord de l'administration : les indicateurs clés du périmètre (établissement, ou pays pour le superadmin). */
export default function AdminHome() {
  const { data: session } = authClient.useSession()
  const superadmin = String(session?.user.role ?? "").split(",").map((role) => role.trim()).includes("superadmin")
  const query = useStatistics()

  return <main className="space-y-5 px-4 py-6 md:px-8 lg:px-10">
    <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold"><LayoutDashboard className="size-6 text-teal-700" />Tableau de bord</h1>
        <p className="text-sm text-muted-foreground">{superadmin ? "Tous les établissements" : "Votre établissement"} · chiffres agrégés, mis à jour à chaque visite.</p>
      </div>
      <Link to="/admin/statistiques" className="inline-flex h-9 items-center rounded-lg border px-3 text-sm font-medium hover:bg-muted"><ChartBar className="mr-1.5 size-4" />Toutes les statistiques<ArrowRight className="ml-1.5 size-4" /></Link>
    </header>
    {query.isLoading ? <div className="grid gap-4 md:grid-cols-4">{Array.from({ length: 8 }, (_, index) => <Skeleton key={index} className="h-28" />)}</div>
      : query.isError || !query.data ? <Card><CardContent className="p-6 text-sm text-destructive">{query.error instanceof Error ? query.error.message : "Indicateurs indisponibles."}</CardContent></Card>
        : <>
          <KpiGrid indicators={query.data.indicators} />
          <div className="grid gap-5 xl:grid-cols-2">
            <LinesCard indicators={query.data.indicators} />
            <IntakesCard indicators={query.data.indicators} />
          </div>
          <p className="text-xs text-muted-foreground">« — » : effectif inférieur à {MIN_DENOMINATOR} patients, pourcentage non publié.</p>
        </>}
  </main>
}
