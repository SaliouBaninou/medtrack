import { Router } from "express";
import { requireAuthentication, requireRole } from "../middleware/authentication.js";
import { validate } from "../utils/schema-validator.js";
import { patientParams } from "../zod-schema/monitoring.js";
import { intakeBody, intakeParams, intakeSuggestionQuery, intakeUpdateBody } from "../zod-schema/other-intakes.js";
import { createOtherIntake, getIntakeSuggestions, listOtherIntakes, updateOtherIntake } from "../controllers/other-intakes-controller.js";

const router = Router();

// Ce que le patient prend en plus (plantes, automédication, compléments, alcool) : déclaré par le patient ou son médecin,
// lu par l'équipe soignante, analysé en permanence face aux traitements en cours.
router.get("/other-intakes/suggestions", requireAuthentication, requireRole("patient", "medecin", "stagiaire", "psychologue"), validate({ query: intakeSuggestionQuery }), getIntakeSuggestions);
router.get("/patients/:patientId/other-intakes", requireAuthentication, requireRole("patient", "medecin", "stagiaire", "psychologue"), validate({ params: patientParams }), listOtherIntakes);
router.post("/patients/:patientId/other-intakes", requireAuthentication, requireRole("patient", "medecin"), validate({ params: patientParams, body: intakeBody }), createOtherIntake);
router.patch("/patients/:patientId/other-intakes/:intakeId", requireAuthentication, requireRole("patient", "medecin"), validate({ params: intakeParams, body: intakeUpdateBody }), updateOtherIntake);

export default router;
