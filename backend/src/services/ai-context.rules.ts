import type { SafetyReport } from "./drug-safety.rules.js";

/**
 * Assistant d'IA explicatif (P5), sans accès base ni réseau.
 * L'assistant ne reçoit que des données pseudonymisées, construites ici champ par champ (jamais par copie d'objet) :
 * tranche d'âge, sexe, codes cliniques, valeurs biologiques, médicaments, durées relatives. Ni nom, ni contact,
 * ni code MedTrack, ni numéro de dossier, ni établissement, ni soignant, ni date exacte, ni texte libre saisi.
 * Il ne décide rien et n'écrit rien : ses réponses sont seulement affichées à l'équipe soignante.
 */

const DAY = 86_400_000;
const epochDay = (date: string) => Math.floor(Date.parse(`${date.slice(0, 10)}T00:00:00Z`) / DAY);

/** Tranche d'âge (jamais l'âge exact ni la date de naissance). */
export const ageBand = (dateOfBirth: string | null, today: string): string | null => {
  if (!dateOfBirth) return null;
  const [by, bm, bd] = dateOfBirth.slice(0, 10).split("-").map(Number) as [number, number, number];
  const [ty, tm, td] = today.slice(0, 10).split("-").map(Number) as [number, number, number];
  const age = ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
  if (age < 0) return null;
  if (age < 5) return "0-4 ans";
  if (age < 15) return "5-14 ans";
  if (age >= 65) return "65 ans et plus";
  // Tranches de 10 ans : 15-24, 25-34, 35-44, 45-54, 55-64.
  const start = age < 25 ? 15 : Math.floor((age - 25) / 10) * 10 + 25;
  return `${start}-${start + 9} ans`;
};

/** Date relative à aujourd'hui, arrondie (« il y a 3 mois », « dans 12 jours ») : aucune date exacte n'est transmise. */
export const relativeDate = (date: string | null | undefined, today: string): string | null => {
  if (!date) return null;
  const days = epochDay(today) - epochDay(date);
  const future = days < 0;
  const n = Math.abs(days);
  const amount = n === 0 ? null : n < 14 ? `${n} jour${n > 1 ? "s" : ""}` : n < 60 ? `${Math.round(n / 7)} semaines` : n < 730 ? `${Math.round(n / 30.4)} mois` : `${Math.round(n / 365.25)} ans`;
  if (!amount) return "aujourd'hui";
  return future ? `dans ${amount}` : `il y a ${amount}`;
};

export const normalizeSex = (gender: string | null | undefined): "F" | "M" | null => {
  const value = (gender ?? "").trim().toLowerCase();
  return value.startsWith("f") ? "F" : value.startsWith("m") || value.startsWith("h") ? "M" : null;
};

/* ---------- Synthèse du dossier ---------- */

export type ScheduleFact = { type: "DAILY"; times: string[] } | { type: "WEEKLY"; days: number[]; times: string[] } | { type: "INTERVAL"; everyDays: number; times: string[] };

/** Faits structurés lus en base. Les champs absents de la sortie (identité, texte libre) ne sont jamais recopiés. */
export type SummaryFacts = {
  dateOfBirth: string | null;
  gender: string | null;
  careStatus: string;
  careStatusSince: string | null;
  diagnosis: { status: string; hivType: string; diagnosedOn: string; careEntryOn: string | null } | null;
  whoStage: { stage: number; assessedOn: string } | null;
  arvLine: number | null;
  treatments: { medication: string; inn: string | null; doseQuantity: string; doseUnit: string; schedule: ScheduleFact; prescriptionStatus: string; startDate: string }[];
  adherence30d: { evaluated: number; taken: number; takenLate: number; notTaken: number; missed: number; rate: number | null };
  labs: { type: "VIRAL_LOAD" | "CD4"; value: number | null; belowDetection: boolean; sampledOn: string }[];
  labSummary: { viralLoadStatus: string | null; failureSuspected: boolean; nextViralLoadDueOn: string | null; viralLoadOverdue: boolean; cd4Status: string | null };
  infections: { condition: string; certainty: string; status: string; diagnosedOn: string }[];
  allergies: { allergyType: string; substance: string; severity: string | null; status: string }[];
  openAlerts: { type: string; severity: string; createdAt: string }[];
  sideEffects: { severity: string; status: string; medication: string | null; reportedOn: string }[];
  nextAppointment: { type: string; scheduledAt: string } | null;
  lastAppointment: { type: string; status: string; scheduledAt: string } | null;
  otherIntakes: { category: string; name: string }[];
};

const DAYS = ["", "lun", "mar", "mer", "jeu", "ven", "sam", "dim"];
export const describeSchedule = (schedule: ScheduleFact) => {
  const times = schedule.times.join(", ");
  if (schedule.type === "DAILY") return `chaque jour à ${times}`;
  if (schedule.type === "WEEKLY") return `les ${schedule.days.map((day) => DAYS[day]).join(", ")} à ${times}`;
  return `tous les ${schedule.everyDays} jours à ${times}`;
};

const percent = (rate: number | null) => rate === null ? null : `${Math.round(rate * 100)} %`;

export const buildSummaryContext = (facts: SummaryFacts, today: string) => ({
  patient: { trancheAge: ageBand(facts.dateOfBirth, today), sexe: normalizeSex(facts.gender), statutPriseEnCharge: facts.careStatus, depuis: relativeDate(facts.careStatusSince, today) },
  diagnosticVih: facts.diagnosis ? {
    statut: facts.diagnosis.status, type: facts.diagnosis.hivType,
    diagnostique: relativeDate(facts.diagnosis.diagnosedOn, today), entreeEnSoins: relativeDate(facts.diagnosis.careEntryOn, today),
  } : null,
  stadeOms: facts.whoStage ? { stade: facts.whoStage.stage, evalue: relativeDate(facts.whoStage.assessedOn, today) } : null,
  ligneArv: facts.arvLine,
  traitementsEnCours: facts.treatments.map((item) => ({
    medicament: item.medication, dci: item.inn, dose: `${item.doseQuantity} ${item.doseUnit}`, rythme: describeSchedule(item.schedule),
    statutOrdonnance: item.prescriptionStatus, debut: relativeDate(item.startDate, today),
  })),
  observance30Jours: {
    prisesEvaluees: facts.adherence30d.evaluated, prisesALHeure: facts.adherence30d.taken, prisesEnRetard: facts.adherence30d.takenLate,
    nonPrises: facts.adherence30d.notTaken, manquees: facts.adherence30d.missed, taux: percent(facts.adherence30d.rate),
  },
  biologie: {
    resultats: facts.labs.slice(0, 6).map((row) => ({
      examen: row.type === "VIRAL_LOAD" ? "charge virale (copies/mL)" : "CD4 (/µL)",
      valeur: row.belowDetection ? "indétectable" : row.value, preleve: relativeDate(row.sampledOn, today),
    })),
    statutChargeVirale: facts.labSummary.viralLoadStatus, echecVirologiqueSuspecte: facts.labSummary.failureSuspected,
    prochaineChargeVirale: relativeDate(facts.labSummary.nextViralLoadDueOn, today), chargeViraleEnRetard: facts.labSummary.viralLoadOverdue,
    statutCd4: facts.labSummary.cd4Status,
  },
  infectionsOpportunistes: facts.infections.map((item) => ({ affection: item.condition, certitude: item.certainty, statut: item.status, diagnostiquee: relativeDate(item.diagnosedOn, today) })),
  allergies: facts.allergies.map((item) => ({ type: item.allergyType, substance: item.substance, gravite: item.severity, statut: item.status })),
  alertesOuvertes: facts.openAlerts.map((item) => ({ type: item.type, gravite: item.severity, depuis: relativeDate(item.createdAt, today) })),
  effetsIndesirablesDeclares: facts.sideEffects.map((item) => ({ gravite: item.severity, statut: item.status, medicament: item.medication, declare: relativeDate(item.reportedOn, today) })),
  autresPrisesDeclarees: facts.otherIntakes.map((item) => ({ categorie: item.category, nom: item.name })),
  rendezVous: {
    prochain: facts.nextAppointment ? { type: facts.nextAppointment.type, quand: relativeDate(facts.nextAppointment.scheduledAt, today) } : null,
    dernier: facts.lastAppointment ? { type: facts.lastAppointment.type, statut: facts.lastAppointment.status, quand: relativeDate(facts.lastAppointment.scheduledAt, today) } : null,
  },
});

/* ---------- Explication du contrôle de sécurité ---------- */

/** Constats du moteur de règles (P4), tels quels : l'assistant reformule, il n'ajoute aucun constat. */
export const buildSafetyContext = (report: SafetyReport, patient: { dateOfBirth: string | null; gender: string | null }, today: string) => ({
  patient: { trancheAge: ageBand(patient.dateOfBirth, today), sexe: normalizeSex(patient.gender) },
  analyseComplete: report.analysisComplete,
  medicamentsSansSubstanceConnue: report.medicationsWithoutIngredients,
  constats: report.findings.map((finding) => ({
    cle: finding.key, nature: finding.kind, gravite: finding.severity, avecTraitementEnCours: finding.withCurrentTreatment,
    medicaments: finding.medications, substances: finding.substances, description: finding.description,
    recommandationDeLaBase: finding.recommendation, statutRelecture: finding.reviewStatus,
    source: finding.source ? [finding.source.name, finding.source.publisher, finding.source.reference].filter(Boolean).join(" — ") : null,
    justificationExigee: finding.requiresJustification,
  })),
});

/* ---------- Garde-fou avant envoi ---------- */

/**
 * Dernier contrôle avant tout envoi : si une donnée identifiante du patient apparaît dans le texte à transmettre
 * (nom, code, téléphone, e-mail, n° de dossier, lieu), l'envoi est refusé. Comparaison sans accents ni casse.
 */
/** Valeurs textuelles et numériques d'un objet, sans les noms de champs (« patient » est un nom de champ, pas une donnée). */
export const jsonValues = (value: unknown): string => {
  if (value === null || value === undefined) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(jsonValues).filter(Boolean).join("\n");
  if (typeof value === "object") return Object.values(value).map(jsonValues).filter(Boolean).join("\n");
  return "";
};

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export const identifierLeaks = (payload: string, identifiers: readonly (string | null | undefined)[]): string[] => {
  const text = fold(payload);
  const leaks: string[] = [];
  for (const raw of identifiers) {
    const value = raw?.trim();
    if (!value || value.length < 3) continue;
    const onlyDigits = value.replace(/\D/g, "");
    // Numéro (téléphone, date de naissance) : mêmes chiffres dans le même ordre, séparateurs indifférents.
    if (/^[\d\s+()./-]+$/.test(value) && onlyDigits.length >= 6) {
      if (new RegExp(`(?<!\\d)${onlyDigits.split("").join("[\\s.()/+-]*")}(?!\\d)`).test(payload)) leaks.push(value);
      continue;
    }
    // Nom complet et chacun de ses mots significatifs (≥ 4 lettres).
    const parts = [value, ...value.split(/[\s,'-]+/).filter((part) => part.length >= 4)];
    if (parts.some((part) => text.includes(fold(part)))) leaks.push(value);
  }
  return leaks;
};

/* ---------- Réponses attendues ---------- */

export type SummaryAnswer = { sections: { title: string; points: string[] }[]; missingData: string[] };
export type SafetyAnswer = { explanations: { key: string; explanation: string; toCheck: string[] }[] };

/** Ne garde que les explications rattachées à un constat réel du moteur (l'assistant ne peut pas en inventer). */
export const keepKnownExplanations = (answer: SafetyAnswer, report: SafetyReport): SafetyAnswer => {
  const keys = new Set(report.findings.map((finding) => finding.key));
  const seen = new Set<string>();
  return { explanations: answer.explanations.filter((item) => keys.has(item.key) && !seen.has(item.key) && seen.add(item.key)) };
};

/* ---------- Limite de fréquence ---------- */

export const AI_RATE_LIMIT = { requests: 10, windowMs: 10 * 60_000 };
/** Fenêtre glissante par utilisateur ; renvoie le délai d'attente en secondes, ou 0 si la demande est permise (et comptée). */
export const takeRateSlot = (store: Map<string, number[]>, key: string, now: number, limit = AI_RATE_LIMIT) => {
  const recent = (store.get(key) ?? []).filter((at) => now - at < limit.windowMs);
  if (recent.length >= limit.requests) { store.set(key, recent); return Math.ceil((recent[0]! + limit.windowMs - now) / 1000); }
  recent.push(now); store.set(key, recent);
  return 0;
};

/* ---------- Hébergement de l'assistant ---------- */

/**
 * Le consentement promet un assistant « installé sur les serveurs de MedTrack » : l'adresse configurée doit être
 * locale ou sur un réseau privé (localhost, 10.x, 172.16-31.x, 192.168.x, nom de service sans domaine, .local, .internal).
 */
export const isPrivateHost = (hostname: string) => {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host === "::1" || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost")) return true;
  if (/^(fc|fd)[0-9a-f]{2}:/.test(host)) return true;
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
  }
  return !host.includes(".") && !host.includes(":");
};
