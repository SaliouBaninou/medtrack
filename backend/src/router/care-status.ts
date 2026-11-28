import { Router } from "express";
import { requireAuthentication, requireRole } from "../middleware/authentication.js";
import { validate } from "../utils/schema-validator.js";
import { careStatusParams, careStatusSchema, fileNumberSchema } from "../zod-schema/care-status.js";
import { getCareStatus, setCareStatus, setFileNumber } from "../controllers/care-status-controller.js";

const router = Router();

// Lecture : équipe soignante ayant accès au dossier (pas le patient). Écriture : médecin traitant uniquement.
router.get("/patients/:patientId/care-status", requireAuthentication, requireRole("medecin", "stagiaire", "psychologue"), validate({ params: careStatusParams }), getCareStatus);
router.post("/patients/:patientId/care-status", requireAuthentication, requireRole("medecin"), validate({ params: careStatusParams, body: careStatusSchema }), setCareStatus);
router.put("/patients/:patientId/file-number", requireAuthentication, requireRole("medecin"), validate({ params: careStatusParams, body: fileNumberSchema }), setFileNumber);

export default router;
