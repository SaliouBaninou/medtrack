import { Router } from "express";
import { requireAuthentication, requireRole } from "../middleware/authentication.js";
import { validate } from "../utils/schema-validator.js";
import {
  adherenceQuery, alertActionBody, hivLabBody, hivLabParams, hivLabRetractBody, alertListQuery, alertParams, patientParams, sideEffectBody, sideEffectParams, sideEffectReviewBody,
} from "../zod-schema/monitoring.js";
import { createHivLab, listHivLabs, retractHivLab } from "../controllers/hiv-labs-controller.js";
import {
  createSideEffect, getDoctorDashboard, getPatientAdherence, listAlerts, listPatientAlerts, listSideEffects, reviewSideEffect, updateAlert,
} from "../controllers/monitoring-controller.js";

const router = Router();

// Observance (F19, F20) : le patient, le médecin qui le suit et le stagiaire affecté.
router.get("/patients/:patientId/adherence", requireAuthentication, requireRole("patient", "medecin", "stagiaire", "psychologue"), validate({ params: patientParams, query: adherenceQuery }), getPatientAdherence);

// Effets indésirables déclarés (F18) : le patient déclare, le médecin examine.
router.get("/patients/:patientId/side-effects", requireAuthentication, requireRole("patient", "medecin", "stagiaire", "psychologue"), validate({ params: patientParams }), listSideEffects);
router.post("/patients/:patientId/side-effects", requireAuthentication, requireRole("patient"), validate({ params: patientParams, body: sideEffectBody }), createSideEffect);
router.post("/patients/:patientId/side-effects/:reportId/review", requireAuthentication, requireRole("medecin"), validate({ params: sideEffectParams, body: sideEffectReviewBody }), reviewSideEffect);

// Suivi biologique du VIH : charge virale et CD4, saisis par le médecin, consultables par le patient et le stagiaire.
router.get("/patients/:patientId/hiv-labs", requireAuthentication, requireRole("patient", "medecin", "stagiaire", "psychologue"), validate({ params: patientParams }), listHivLabs);
router.post("/patients/:patientId/hiv-labs", requireAuthentication, requireRole("medecin"), validate({ params: patientParams, body: hivLabBody }), createHivLab);
router.post("/patients/:patientId/hiv-labs/:resultId/retract", requireAuthentication, requireRole("medecin"), validate({ params: hivLabParams, body: hivLabRetractBody }), retractHivLab);

// Alertes (F21 à F23).
router.get("/patients/:patientId/alerts", requireAuthentication, requireRole("medecin", "stagiaire", "psychologue"), validate({ params: patientParams }), listPatientAlerts);
router.get("/alerts", requireAuthentication, requireRole("medecin"), validate({ query: alertListQuery }), listAlerts);
router.patch("/alerts/:alertId", requireAuthentication, requireRole("medecin"), validate({ params: alertParams, body: alertActionBody }), updateAlert);

// Tableau de bord du médecin (F24).
router.get("/doctor/dashboard", requireAuthentication, requireRole("medecin"), getDoctorDashboard);

export default router;
