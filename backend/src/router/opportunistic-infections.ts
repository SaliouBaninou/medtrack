import { Router } from "express";
import { requireAuthentication, requireRole } from "../middleware/authentication.js";
import { validate } from "../utils/schema-validator.js";
import { infectionItemParams, infectionParams, infectionRetractSchema, infectionSchema } from "../zod-schema/opportunistic-infections.js";
import { createInfection, getInfections, retractInfection, updateInfection } from "../controllers/opportunistic-infections-controller.js";

const router = Router();

// Lecture : toute personne ayant accès au dossier. Écriture : médecin traitant uniquement.
router.get("/patients/:patientId/opportunistic-infections", requireAuthentication, requireRole("patient", "medecin", "stagiaire", "psychologue"), validate({ params: infectionParams }), getInfections);
router.post("/patients/:patientId/opportunistic-infections", requireAuthentication, requireRole("medecin"), validate({ params: infectionParams, body: infectionSchema }), createInfection);
router.patch("/patients/:patientId/opportunistic-infections/:infectionId", requireAuthentication, requireRole("medecin"), validate({ params: infectionItemParams, body: infectionSchema }), updateInfection);
router.post("/patients/:patientId/opportunistic-infections/:infectionId/retract", requireAuthentication, requireRole("medecin"), validate({ params: infectionItemParams, body: infectionRetractSchema }), retractInfection);

export default router;
