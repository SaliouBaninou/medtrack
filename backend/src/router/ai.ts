import { Router } from "express";
import { requireAuthentication, requireRole } from "../middleware/authentication.js";
import { validate } from "../utils/schema-validator.js";
import { patientPrescriptionParams, safetyCheckSchema } from "../zod-schema/prescriptions.js";
import { getAiAvailability, postRecordSummary, postSafetyExplanation } from "../controllers/ai-controller.js";

const router = Router();

// Assistant d'IA explicatif (P5) : lecture seule, équipe soignante uniquement (jamais le patient).
router.get("/patients/:patientId/ai/availability", requireAuthentication, requireRole("medecin", "stagiaire", "psychologue"), validate({ params: patientPrescriptionParams }), getAiAvailability);
router.post("/patients/:patientId/ai/summary", requireAuthentication, requireRole("medecin", "stagiaire", "psychologue"), validate({ params: patientPrescriptionParams }), postRecordSummary);
router.post("/patients/:patientId/ai/explain-safety", requireAuthentication, requireRole("medecin"), validate({ params: patientPrescriptionParams, body: safetyCheckSchema }), postSafetyExplanation);

export default router;
