import { useState, type FormEvent } from "react"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useConsentTexts, useRegisterPatient } from "@/hooks/use-patients"
import { patientSchema, type PatientInput } from "@/zod-schemas/patients"

const SITUATIONS = ["Célibataire", "Marié(e)", "Divorcé(e)", "Veuf(ve)"] as const
const emptyProfile = { name: "", email: "", dateOfBirth: "", placeOfBirth: "", residence: "", phone: "", profession: "", gender: "Féminin", situation: "Célibataire" }
type FormValues = typeof emptyProfile

/**
 * Enregistrement d'un patient par son médecin (P2.2). L'e-mail est facultatif : sans e-mail, le dossier existe
 * mais le patient ne peut pas se connecter ; on pourra lui envoyer un accès plus tard depuis la liste.
 */
export function RegisterPatientDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const register = useRegisterPatient()
  const consentTexts = useConsentTexts(open)
  const [values, setValues] = useState<FormValues>(emptyProfile)
  const [careConsent, setCareConsent] = useState(false)
  const [researchConsent, setResearchConsent] = useState(false)
  const [aiConsent, setAiConsent] = useState(false)
  const [errors, setErrors] = useState<Partial<Record<keyof FormValues, string>>>({})

  const set = (name: keyof FormValues, value: string) => setValues((current) => ({ ...current, [name]: value }))
  const close = () => { setValues(emptyProfile); setCareConsent(false); setResearchConsent(false); setAiConsent(false); setErrors({}); onOpenChange(false) }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const { name, email, ...profile } = values
    const parsed = patientSchema.safeParse(profile)
    const nextErrors: Partial<Record<keyof FormValues, string>> = {}
    if (name.trim().length < 2) nextErrors.name = "Le nom doit contenir au moins 2 caractères"
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) nextErrors.email = "Adresse e-mail invalide"
    if (!parsed.success) for (const issue of parsed.error.issues) nextErrors[issue.path[0] as keyof FormValues] ??= issue.message
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length || !parsed.success || !consentTexts.data) return
    try {
      const result = await register.mutateAsync({
        ...(parsed.data as PatientInput), name: name.trim(), ...(email.trim() ? { email: email.trim() } : {}),
        consents: { version: consentTexts.data.version, care: true, research: researchConsent, aiAssist: aiConsent },
      })
      toast.success("Patient enregistré", { description: result.message })
      close()
    } catch (error) {
      toast.error("Enregistrement impossible", { description: error instanceof Error ? error.message : "Réessayez." })
    }
  }

  const field = (name: keyof FormValues, label: string, type = "text", required = true) => <label className="grid gap-1.5 text-sm">
    <span className="font-medium">{label}{required && " *"}</span>
    <Input type={type} value={values[name]} onChange={(event) => set(name, event.target.value)} aria-invalid={Boolean(errors[name])} />
    {errors[name] && <span className="text-xs text-destructive">{errors[name]}</span>}
  </label>

  return <Dialog open={open} onOpenChange={(next) => { if (!next) close() }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader><DialogTitle>Enregistrer un patient</DialogTitle><DialogDescription>Le patient sera suivi par vous dans votre établissement. Sans e-mail, il n’aura pas accès à l’application ; vous pourrez lui envoyer un accès plus tard.</DialogDescription></DialogHeader>
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => void submit(event)}>
        {field("name", "Nom complet")}
        {field("email", "E-mail (facultatif)", "email", false)}
        {field("dateOfBirth", "Date de naissance", "date")}
        {field("placeOfBirth", "Lieu de naissance")}
        {field("residence", "Résidence")}
        {field("phone", "Téléphone", "tel")}
        {field("profession", "Profession")}
        <label className="grid gap-1.5 text-sm"><span className="font-medium">Genre *</span><select className="h-9 rounded-lg border bg-background px-2" value={values.gender} onChange={(event) => set("gender", event.target.value)}><option value="Féminin">Féminin</option><option value="Masculin">Masculin</option></select></label>
        <label className="grid gap-1.5 text-sm"><span className="font-medium">Situation familiale *</span><select className="h-9 rounded-lg border bg-background px-2" value={values.situation} onChange={(event) => set("situation", event.target.value)}>{SITUATIONS.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>

        <fieldset className="space-y-3 rounded-xl border p-4 sm:col-span-2">
          <legend className="px-1 text-sm font-semibold">Consentement recueilli auprès du patient</legend>
          {consentTexts.isLoading ? <Loader2 className="size-4 animate-spin" /> : consentTexts.isError ? <p className="text-sm text-destructive">Textes de consentement indisponibles : enregistrement impossible.</p> : consentTexts.data && <>
            <label className="flex gap-3 text-sm"><input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-teal-700" checked={careConsent} onChange={(event) => setCareConsent(event.target.checked)} /><span><strong>{consentTexts.data.texts.CARE.title} (obligatoire)</strong> — j’atteste avoir lu ce texte au patient et recueilli son accord : <em>« {consentTexts.data.texts.CARE.body} »</em></span></label>
            <label className="flex gap-3 text-sm"><input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-teal-700" checked={researchConsent} onChange={(event) => setResearchConsent(event.target.checked)} /><span><strong>{consentTexts.data.texts.RESEARCH.title} (facultatif)</strong> — le patient accepte : <em>« {consentTexts.data.texts.RESEARCH.body} »</em></span></label>
            <label className="flex gap-3 text-sm"><input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-teal-700" checked={aiConsent} onChange={(event) => setAiConsent(event.target.checked)} /><span><strong>{consentTexts.data.texts.AI_ASSIST.title} (facultatif)</strong> — le patient accepte : <em>« {consentTexts.data.texts.AI_ASSIST.body} »</em></span></label>
            <p className="text-xs text-muted-foreground">Version {consentTexts.data.version}. Le consentement est enregistré à votre nom ; le patient pourra le modifier depuis l’application s’il y accède.</p>
          </>}
        </fieldset>

        <DialogFooter className="sm:col-span-2"><Button type="button" variant="outline" onClick={close}>Annuler</Button><Button type="submit" disabled={register.isPending || !careConsent || !consentTexts.data}>{register.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}Enregistrer le patient</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
