import { Router } from "express";
import { requireAuthentication, requireRole } from "../middleware/authentication.js";
import { validate } from "../utils/schema-validator.js";
import { agendaQuery, appointmentParams, appointmentPatientParams, appointmentStatusSchema, createAppointmentSchema, updateAppointmentSchema } from "../zod-schema/appointments.js";
import { createAppointment, getAgenda, listPatientAppointments, updateAppointment, updateAppointmentStatus } from "../controllers/appointments-controller.js";

const router = Router();

// Agenda du professionnel connecté (médecin ou psychologue).
router.get("/appointments", requireAuthentication, requireRole("medecin", "psychologue"), validate({ query: agendaQuery }), getAgenda);

// Rendez-vous d'un patient : lecture pour tous ceux qui ont accès au dossier, gestion par le médecin traitant et le psychologue relié.
router.get("/patients/:patientId/appointments", requireAuthentication, requireRole("patient", "medecin", "stagiaire", "psychologue"), validate({ params: appointmentPatientParams }), listPatientAppointments);
router.post("/patients/:patientId/appointments", requireAuthentication, requireRole("medecin", "psychologue"), validate({ params: appointmentPatientParams, body: createAppointmentSchema }), createAppointment);
router.patch("/patients/:patientId/appointments/:appointmentId", requireAuthentication, requireRole("medecin", "psychologue"), validate({ params: appointmentParams, body: updateAppointmentSchema }), updateAppointment);
router.post("/patients/:patientId/appointments/:appointmentId/status", requireAuthentication, requireRole("medecin", "psychologue"), validate({ params: appointmentParams, body: appointmentStatusSchema }), updateAppointmentStatus);

export default router;
