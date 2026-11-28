import type { Request, Response } from "express";
import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { patient } from "../db/schema.js";
import type { AuthenticatedLocals } from "../middleware/authentication.js";
import { recordAudit } from "../services/audit.js";
import { takeRateSlot } from "../services/ai-context.rules.js";
import { AiPrivacyError, explainSafety, summarizeRecord } from "../services/ai-explain.js";
import { AiInvalidAnswerError, AiUnavailableError, aiStatus } from "../services/ai-provider.js";
import { leavesCare, type CareStatus } from "../services/care-status.rules.js";
import { consentState } from "../services/consent.rules.js";
import { checkPrescriptionSafety } from "../services/drug-safety.js";
import { loadPatientAccess, type GrantedAccess } from "../services/patient-access.js";
import { loadConsentRows } from "./privacy-controller.js";

/**
 * Assistant d'IA explicatif (P5), en lecture seule, réservé à l'équipe soignante.
 * - Synthèse du dossier : médecin traitant, stagiaire affecté, psychologue relié.
 * - Explication du contrôle de sécurité d'une ordonnance : médecin traitant (seul à prescrire).
 * Conditions : assistant configuré sur un serveur de MedTrack, consentement AI_ASSIST du patient, patient suivi.
 * Rien n'est enregistré dans le dossier ; chaque demande est tracée (empreinte des données envoyées, pas leur contenu).
 */

type Locals = Partial<AuthenticatedLocals>;
const notFound = { success: false, message: "Patient introuvable ou non suivi par vous." };
export const AI_DISCLAIMER = "Générée par IA — à vérifier, ne remplace pas l’avis médical.";
const rateStore = new Map<string, number[]>();

type Availability = { available: true } | { available: false; code: "AI_NOT_CONFIGURED" | "AI_CONSENT_MISSING" | "PATIENT_OUT_OF_CARE"; message: string };

const availability = async (patientId: string): Promise<Availability> => {
  const status = aiStatus();
  if (!status.configured) return { available: false, code: "AI_NOT_CONFIGURED", message: status.reason };
  const [row] = await db.select({ careStatus: patient.careStatus }).from(patient).where(eq(patient.id, patientId)).limit(1);
  if (row && leavesCare(row.careStatus as CareStatus)) return { available: false, code: "PATIENT_OUT_OF_CARE", message: "Le patient n’est plus suivi : l’assistant n’est pas disponible pour ce dossier." };
  if (!consentState(await loadConsentRows(patientId)).aiAssist?.granted) {
    return { available: false, code: "AI_CONSENT_MISSING", message: "Le patient n’a pas donné son accord à l’utilisation de l’assistant d’IA (réglable depuis son profil dans l’application)." };
  }
  return { available: true };
};

const audit = (access: GrantedAccess, res: Response<unknown, Locals>, action: string, outcome: "SUCCESS" | "DENIED", metadata: Record<string, unknown>, reason?: string) =>
  recordAudit({
    actorUserId: res.locals.user!.id, actorRole: res.locals.user!.role ?? null, patientId: access.patientId, etablissementId: access.etablissementId,
    action, entityType: "PATIENT", entityId: access.patientId, outcome, reason: reason ?? null, metadata,
  }).catch((error) => console.error("Trace d'audit IA non enregistrée :", error));

/** Erreurs communes : moteur absent (503), réponse inexploitable (502), donnée identifiante détectée (422). */
const failure = (res: Response, error: unknown) => {
  if (error instanceof AiUnavailableError) return res.status(503).json({ success: false, code: "AI_UNAVAILABLE", message: error.message });
  if (error instanceof AiInvalidAnswerError) return res.status(502).json({ success: false, code: "AI_INVALID_ANSWER", message: error.message });
  if (error instanceof AiPrivacyError) return res.status(422).json({ success: false, code: "AI_PRIVACY_GUARD", message: error.message });
  console.error("Assistant d'IA :", error);
  return res.status(500).json({ success: false, message: "Impossible d’obtenir la réponse de l’assistant d’IA." });
};

/** Prépare une demande : accès, disponibilité, limite de fréquence. Renvoie l'accès accordé, ou null si la réponse est déjà envoyée. */
const prepare = async (req: Request<{ patientId: string }>, res: Response<unknown, Locals>, allowedAs: ("doctor" | "intern" | "psychologist")[], action: string) => {
  const access = await loadPatientAccess(res.locals.user!, req.params.patientId, allowedAs);
  if (!access.allowed || access.as === "patient") { res.status(404).json(notFound); return null; }
  const state = await availability(access.patientId);
  if (!state.available) {
    void audit(access, res, action, "DENIED", {}, state.code);
    res.status(409).json({ success: false, code: state.code, message: state.message });
    return null;
  }
  const wait = takeRateSlot(rateStore, res.locals.user!.id, Date.now());
  if (wait) { res.status(429).json({ success: false, code: "AI_RATE_LIMITED", message: `Trop de demandes à l’assistant. Réessayez dans ${Math.ceil(wait / 60)} min.` }); return null; }
  return access;
};

export const getAiAvailability = async (req: Request<{ patientId: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor", "intern", "psychologist"]);
    if (!access.allowed || access.as === "patient") return res.status(404).json(notFound);
    return res.json({ success: true, disclaimer: AI_DISCLAIMER, ...(await availability(access.patientId)) });
  } catch (error) {
    return failure(res, error);
  }
};

export const postRecordSummary = async (req: Request<{ patientId: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await prepare(req, res, ["doctor", "intern", "psychologist"], "AI_RECORD_SUMMARY");
    if (!access) return;
    const result = await summarizeRecord(access.patientId);
    if (!result) return res.status(404).json(notFound);
    void audit(access, res, "AI_RECORD_SUMMARY", "SUCCESS", { model: result.model, payloadSha256: result.digest });
    return res.json({ success: true, disclaimer: AI_DISCLAIMER, model: result.model, generatedAt: result.generatedAt, summary: result.answer });
  } catch (error) {
    return failure(res, error);
  }
};

/** Le contrôle de sécurité est recalculé ici par le moteur de règles : l'assistant n'explique que ses constats, jamais ceux du navigateur. */
export const postSafetyExplanation = async (req: Request<{ patientId: string }, {}, { medicationIds: string[]; excludePrescriptionId?: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await prepare(req, res, ["doctor"], "AI_SAFETY_EXPLANATION");
    if (!access) return;
    const report = await checkPrescriptionSafety({
      patientId: access.patientId, medicationIds: req.body.medicationIds,
      ...(req.body.excludePrescriptionId ? { excludePrescriptionId: req.body.excludePrescriptionId } : {}),
    });
    if (!report.findings.length) return res.json({ success: true, disclaimer: AI_DISCLAIMER, explanations: [], safety: report });
    const result = await explainSafety(access.patientId, report);
    if (!result) return res.status(404).json(notFound);
    void audit(access, res, "AI_SAFETY_EXPLANATION", "SUCCESS", { model: result.model, payloadSha256: result.digest, findings: report.findings.length });
    return res.json({ success: true, disclaimer: AI_DISCLAIMER, model: result.model, generatedAt: result.generatedAt, explanations: result.answer.explanations, safety: report });
  } catch (error) {
    return failure(res, error);
  }
};
