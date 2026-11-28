import { Router } from "express";
import { requireAuthentication, requireRole } from "../middleware/authentication.js";
import { validate } from "../utils/schema-validator.js";
import {
  createPsychNoteSchema, createPsychologistSchema, patientPsychologistBody, patientPsychologistParams, psychologistFilterSchema, psychologistIdSchema, updatePsychologistSchema,
} from "../zod-schema/psychologists.js";
import {
  createPsychNote, createPsychologist, deactivatePsychologist, getAvailablePsychologists, getPatientPsychologist, getPsychologists, listPsychNotes,
  resendPsychologistInvitation, setPatientPsychologist, updatePsychologist,
} from "../controllers/psychologists-controller.js";

const router = Router();

// Administration de l'établissement.
router.get("/psychologists", requireAuthentication, requireRole("admin"), validate({ query: psychologistFilterSchema }), getPsychologists);
router.post("/psychologists", requireAuthentication, requireRole("admin"), validate({ body: createPsychologistSchema }), createPsychologist);
router.get("/psychologists/available", requireAuthentication, requireRole("medecin"), getAvailablePsychologists);
router.put("/psychologists/:id", requireAuthentication, requireRole("admin"), validate({ params: psychologistIdSchema, body: updatePsychologistSchema }), updatePsychologist);
router.post("/psychologists/:id/invitation", requireAuthentication, requireRole("admin"), validate({ params: psychologistIdSchema }), resendPsychologistInvitation);
router.delete("/psychologists/:id", requireAuthentication, requireRole("admin"), validate({ params: psychologistIdSchema }), deactivatePsychologist);

// Lien patient ↔ psychologue (le patient voit seulement le nom de son psychologue).
router.get("/patients/:patientId/psychologist", requireAuthentication, requireRole("patient", "medecin", "psychologue"), validate({ params: patientPsychologistParams }), getPatientPsychologist);
router.put("/patients/:patientId/psychologist", requireAuthentication, requireRole("medecin"), validate({ params: patientPsychologistParams, body: patientPsychologistBody }), setPatientPsychologist);

// Suivi psychologique : rédigé par le psychologue relié, lu aussi par le médecin traitant (jamais le patient, le stagiaire ni l'administrateur).
router.get("/patients/:patientId/psych-notes", requireAuthentication, requireRole("medecin", "psychologue"), validate({ params: patientPsychologistParams }), listPsychNotes);
router.post("/patients/:patientId/psych-notes", requireAuthentication, requireRole("psychologue"), validate({ params: patientPsychologistParams, body: createPsychNoteSchema }), createPsychNote);

export default router;
