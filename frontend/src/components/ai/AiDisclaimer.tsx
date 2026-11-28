import { Sparkles } from "lucide-react"
import { formatDateTime } from "@/lib/format"

/** Mention obligatoire sous toute réponse de l'assistant d'IA. */
export function AiDisclaimer({ text, model, generatedAt }: { text: string; model?: string | undefined; generatedAt?: string | undefined }) {
  return <p className="flex items-start gap-2 rounded-md border border-violet-300/60 bg-violet-50/60 px-3 py-2 text-xs text-violet-950 dark:bg-violet-950/20 dark:text-violet-100">
    <Sparkles className="mt-0.5 size-3.5 shrink-0" />
    <span><span className="font-semibold">{text}</span>{model && <> Modèle {model}{generatedAt ? `, ${formatDateTime(generatedAt)}` : ""}. Rien n’est enregistré dans le dossier.</>}</span>
  </p>
}
