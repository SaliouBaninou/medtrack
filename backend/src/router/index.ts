import { Router } from "express";
import etablissementRouter from "./etablissements.js";
import patientRouter from "./patients.js";
import hospitalAdminRouter from "./hospital-admins.js";
import doctorRouter from "./doctors.js";
import medicationRouter from "./medications.js";
import medicalRecordRouter from "./medical-records.js";
import internRouter from "./interns.js";
import prescriptionRouter from "./prescriptions.js";
import doseRouter from "./doses.js";
import monitoringRouter from "./monitoring.js";
import privacyRouter from "./privacy.js";
import otherIntakeRouter from "./other-intakes.js";
import statisticsRouter from "./statistics.js";
import psychologistRouter from "./psychologists.js";
import appointmentRouter from "./appointments.js";
import hivDiagnosisRouter from "./hiv-diagnosis.js";
import opportunisticInfectionsRouter from "./opportunistic-infections.js";
import careStatusRouter from "./care-status.js";
import aiRouter from "./ai.js";

const router = Router();

router.use(etablissementRouter);

/**
 * @openapi
 * /api:
 *   get:
 *     summary: Vérification de l'état de l'API
 *     description: Point d'entrée de l'API permettant de vérifier sa disponibilité et son bon fonctionnement.
 *     tags:
 *       - Général
 *     responses:
 *       200:
 *         description: L'API est en ligne et fonctionnelle
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 sa:
 *                   type: string
 *                   example: "Bonjour"
 */
router.use(privacyRouter);
router.use(patientRouter);
router.use(hospitalAdminRouter);
router.use(doctorRouter);
router.use(medicationRouter);
router.use(medicalRecordRouter);
router.use(internRouter);
router.use(prescriptionRouter);
router.use(doseRouter);
router.use(monitoringRouter);
router.use(otherIntakeRouter);
router.use(statisticsRouter);
router.use(psychologistRouter);
router.use(appointmentRouter);
router.use(hivDiagnosisRouter);
router.use(opportunisticInfectionsRouter);
router.use(careStatusRouter);
router.use(aiRouter);

export default router;
