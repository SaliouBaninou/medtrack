import { evaluatePatientAlertsSafely, evaluateRecentPatients } from "../services/alerts.js";
import { markMissedDoses, syncAllDoses } from "../services/dose-generation.js";

/**
 * Tâches périodiques des prises, lancées avec le serveur (désactivables avec DOSE_SCHEDULER=off).
 * - toutes les 5 minutes : prises sans réponse → MISSED ;
 * - toutes les 6 heures (et au démarrage) : fenêtre glissante de 14 jours complétée, ordonnances échues clôturées.
 * Les deux opérations sont réentrantes : plusieurs instances du serveur peuvent les lancer sans risque.
 */
const MISSED_EVERY_MS = 5 * 60_000;
const WINDOW_EVERY_MS = 6 * 60 * 60_000;

const guarded = (name: string, task: () => Promise<unknown>) => {
  let running = false;
  return async () => {
    if (running) return;
    running = true;
    try {
      const result = await task();
      if (process.env.NODE_ENV !== "test") console.log(`[prises] ${name}`, result);
    } catch (error) {
      console.error(`[prises] ${name} a échoué.`, error);
    } finally {
      running = false;
    }
  };
};

export const startDoseScheduler = () => {
  if (process.env.DOSE_SCHEDULER === "off") return () => undefined;
  // Une prise qui passe en MISSED peut déclencher une alerte (série de prises manquées, observance faible).
  const missed = guarded("prises manquées", async () => {
    const result = await markMissedDoses();
    await evaluatePatientAlertsSafely(result.patientIds);
    return { missed: result.missed };
  });
  const window = guarded("fenêtre de 14 jours", async () => ({ ...(await syncAllDoses()), patientsEvaluated: await evaluateRecentPatients() }));
  const timers = [setInterval(missed, MISSED_EVERY_MS), setInterval(window, WINDOW_EVERY_MS)];
  for (const timer of timers) timer.unref();
  void window().then(missed);
  return () => timers.forEach(clearInterval);
};
