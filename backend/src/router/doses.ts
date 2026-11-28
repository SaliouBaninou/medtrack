import { Router } from "express";
import { requireAuthentication, requireRole } from "../middleware/authentication.js";
import { validate } from "../utils/schema-validator.js";
import { doseParams, dosePlanningQuery, doseResponsesBody, timeZoneBody } from "../zod-schema/doses.js";
import { getDosePlanning, recordDoseResponses, updateMyTimeZone } from "../controllers/doses-controller.js";

const router = Router();

/**
 * @openapi
 * /api/patients/{patientId}/doses:
 *   get:
 *     summary: Planning des prises d'un patient
 *     description: Prises prévues sur une période en dates locales du patient (31 jours au plus ; par défaut hier → J+13). Accessible au patient, au médecin qui le suit et au stagiaire affecté.
 *     tags:
 *       - Prises
 *     parameters:
 *       - { in: path, name: patientId, required: true, schema: { type: string } }
 *       - { in: query, name: from, schema: { type: string, format: date } }
 *       - { in: query, name: to, schema: { type: string, format: date } }
 *       - { in: query, name: includeCancelled, schema: { type: string, enum: ["true", "false"] } }
 *     responses:
 *       200: { description: Planning des prises }
 *       404: { description: Patient introuvable ou non suivi }
 */
router.get("/patients/:patientId/doses", requireAuthentication, requireRole("patient", "medecin", "stagiaire", "psychologue"), validate({ params: doseParams, query: dosePlanningQuery }), getDosePlanning);

/** Réponses du patient (J'ai pris / Pas pris + motifs / Rappeler). Résultat par réponse ; un eventId déjà reçu est sans effet. */
router.post("/patients/:patientId/doses/responses", requireAuthentication, requireRole("patient"), validate({ params: doseParams, body: doseResponsesBody }), recordDoseResponses);
/** Fuseau horaire de l'appareil (IANA, ex. « Africa/Dakar ») ; recalcule les prises futures s'il change. */
router.put("/patients/me/time-zone", requireAuthentication, requireRole("patient"), validate({ body: timeZoneBody }), updateMyTimeZone);

export default router;
