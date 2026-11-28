import "dotenv/config";
import { evaluatePatientAlertsSafely } from "../src/services/alerts.js";
import { markMissedDoses, syncAllDoses } from "../src/services/dose-generation.js";

/** Passe manuelle du job des prises : `npm run doses:sync`. */
const window = await syncAllDoses();
const { missed, patientIds } = await markMissedDoses();
await evaluatePatientAlertsSafely(patientIds);
console.log({ ...window, missed, patientsEvaluated: patientIds.length });
