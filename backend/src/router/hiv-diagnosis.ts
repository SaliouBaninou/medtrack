import { Router } from "express";
import { requireAuthentication, requireRole } from "../middleware/authentication.js";
import { validate } from "../utils/schema-validator.js";
import { hivDiagnosisItemParams, hivDiagnosisParams, hivRetractSchema, hivStageSchema, hivTestSchema, saveHivDiagnosisSchema } from "../zod-schema/hiv-diagnosis.js";
import { addHivStage, addHivTest, getHivDiagnosis, retractHivStage, retractHivTest, saveHivDiagnosis } from "../controllers/hiv-diagnosis-controller.js";

const router = Router();

// Lecture : toute personne ayant accès au dossier. Écriture : médecin traitant uniquement.
router.get("/patients/:patientId/hiv-diagnosis", requireAuthentication, requireRole("patient", "medecin", "stagiaire", "psychologue"), validate({ params: hivDiagnosisParams }), getHivDiagnosis);
router.put("/patients/:patientId/hiv-diagnosis", requireAuthentication, requireRole("medecin"), validate({ params: hivDiagnosisParams, body: saveHivDiagnosisSchema }), saveHivDiagnosis);
router.post("/patients/:patientId/hiv-diagnosis/tests", requireAuthentication, requireRole("medecin"), validate({ params: hivDiagnosisParams, body: hivTestSchema }), addHivTest);
router.post("/patients/:patientId/hiv-diagnosis/tests/:itemId/retract", requireAuthentication, requireRole("medecin"), validate({ params: hivDiagnosisItemParams, body: hivRetractSchema }), retractHivTest);
router.post("/patients/:patientId/hiv-diagnosis/stages", requireAuthentication, requireRole("medecin"), validate({ params: hivDiagnosisParams, body: hivStageSchema }), addHivStage);
router.post("/patients/:patientId/hiv-diagnosis/stages/:itemId/retract", requireAuthentication, requireRole("medecin"), validate({ params: hivDiagnosisItemParams, body: hivRetractSchema }), retractHivStage);

export default router;
