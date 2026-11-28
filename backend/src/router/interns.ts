import { Router } from "express";
import { requireAuthentication, requireRole } from "../middleware/authentication.js";
import { validate } from "../utils/schema-validator.js";
import {
  assignmentIdParamsSchema, assignmentParamsSchema, createAssignmentSchema, createInternSchema, internLookupQuery, internPatientsBody, internPatientsParams,
  internFilterSchema, internIdSchema, updateInternSchema,
} from "../zod-schema/interns.js";
import {
  createIntern, createPatientAssignment, deactivateIntern, endPatientAssignment, getMyInterns, lookupInternByEmail,
  getInterns, getPatientAssignments, resendInternInvitation, updateIntern,
  assignPatientsToIntern, getInternAssignmentsForDoctor, unassignPatientsFromIntern,
} from "../controllers/interns-controller.js";

const router = Router();

// Administrateur d'établissement : il crée les comptes des stagiaires de son hôpital et leur envoie l'invitation.
// Médecin : ses stagiaires (ceux à qui il a confié au moins un patient), et recherche d'un stagiaire par e-mail exact.
router.get("/interns/mine", requireAuthentication, requireRole("medecin"), getMyInterns);
router.get("/interns/lookup", requireAuthentication, requireRole("medecin"), validate({ query: internLookupQuery }), lookupInternByEmail);
// Médecin : page « Stagiaires », affectation groupée de ses patients à un stagiaire.
router.get("/interns/:internId/assignments", requireAuthentication, requireRole("medecin"), validate({ params: internPatientsParams }), getInternAssignmentsForDoctor);
router.post("/interns/:internId/assignments", requireAuthentication, requireRole("medecin"), validate({ params: internPatientsParams, body: internPatientsBody }), assignPatientsToIntern);
router.post("/interns/:internId/assignments/end", requireAuthentication, requireRole("medecin"), validate({ params: internPatientsParams, body: internPatientsBody }), unassignPatientsFromIntern);
router.get("/interns", requireAuthentication, requireRole("admin"), validate({ query: internFilterSchema }), getInterns);
router.post("/interns", requireAuthentication, requireRole("admin"), validate({ body: createInternSchema }), createIntern);
router.put("/interns/:id", requireAuthentication, requireRole("admin"), validate({ params: internIdSchema, body: updateInternSchema }), updateIntern);
router.post("/interns/:id/invitation", requireAuthentication, requireRole("admin"), validate({ params: internIdSchema }), resendInternInvitation);
router.delete("/interns/:id", requireAuthentication, requireRole("admin"), validate({ params: internIdSchema }), deactivateIntern);

// Médecin : affectation d'un de ses patients à un stagiaire (F05).
router.get("/patients/:patientId/assignments", requireAuthentication, requireRole("medecin"), validate({ params: assignmentParamsSchema }), getPatientAssignments);
router.post("/patients/:patientId/assignments", requireAuthentication, requireRole("medecin"), validate({ params: assignmentParamsSchema, body: createAssignmentSchema }), createPatientAssignment);
router.delete("/patients/:patientId/assignments/:assignmentId", requireAuthentication, requireRole("medecin"), validate({ params: assignmentIdParamsSchema }), endPatientAssignment);

export default router;
