import { Router } from "express";
import { requireAuthentication, requireRole } from "../middleware/authentication.js";
import { validate } from "../utils/schema-validator.js";
import {
  doctorPrescriptionsQuery, patientPrescriptionParams, prescriptionBodySchema, prescriptionParams, prescriptionStatusSchema, safetyCheckSchema,
} from "../zod-schema/prescriptions.js";
import {
  checkSafety, createPrescription, listDoctorPrescriptions, listPatientPrescriptions, getPatientTreatmentLines, updatePrescription, updatePrescriptionStatus,
} from "../controllers/prescriptions-controller.js";

const router = Router();

// Vue d'ensemble du médecin (page « Traitements »).
router.get("/prescriptions", requireAuthentication, requireRole("medecin"), validate({ query: doctorPrescriptionsQuery }), listDoctorPrescriptions);

// Ordonnances d'un patient : lecture pour le médecin qui le suit, le stagiaire affecté et le patient lui-même.
router.get("/patients/:patientId/prescriptions", requireAuthentication, requireRole("medecin", "stagiaire", "psychologue", "patient"), validate({ params: patientPrescriptionParams }), listPatientPrescriptions);
// Contrôle de sécurité (F38) avant enregistrement : interactions, doublons, allergies, contre-indications.
router.get("/patients/:patientId/treatment-lines", requireAuthentication, requireRole("medecin", "stagiaire", "psychologue", "patient"), validate({ params: patientPrescriptionParams }), getPatientTreatmentLines);
router.post("/patients/:patientId/prescriptions/safety-check", requireAuthentication, requireRole("medecin"), validate({ params: patientPrescriptionParams, body: safetyCheckSchema }), checkSafety);
router.post("/patients/:patientId/prescriptions", requireAuthentication, requireRole("medecin"), validate({ params: patientPrescriptionParams, body: prescriptionBodySchema }), createPrescription);
router.put("/patients/:patientId/prescriptions/:prescriptionId", requireAuthentication, requireRole("medecin"), validate({ params: prescriptionParams, body: prescriptionBodySchema }), updatePrescription);
router.patch("/patients/:patientId/prescriptions/:prescriptionId/status", requireAuthentication, requireRole("medecin"), validate({ params: prescriptionParams, body: prescriptionStatusSchema }), updatePrescriptionStatus);

export default router;
