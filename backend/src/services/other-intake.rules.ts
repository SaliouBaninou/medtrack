import { normalizeText } from "../utils/text.js";
import type { SafetyFinding } from "./drug-safety.rules.js";

/**
 * Ce que le patient prend en plus (plantes, automédication, compléments, alcool) : règles sans accès base.
 * Une prise déclarée entre dans l'analyse de sécurité comme un « médicament » d'identifiant `intake:<id>`.
 */

export type IntakeCategory = "PLANT" | "SELF_MEDICATION" | "SUPPLEMENT" | "ALCOHOL" | "OTHER";

export const INTAKE_CATEGORY_LABELS: Record<IntakeCategory, string> = {
  PLANT: "plante",
  SELF_MEDICATION: "automédication",
  SUPPLEMENT: "complément",
  ALCOHOL: "alcool",
  OTHER: "autre prise",
};

/** Natures de substances proposées au patient selon la catégorie choisie (l'automédication cherche dans les médicaments). */
export const CATEGORY_SUBSTANCE_KINDS: Record<IntakeCategory, ("PLANT" | "SUPPLEMENT" | "ALCOHOL" | "FOOD" | "DRUG")[]> = {
  PLANT: ["PLANT"],
  SELF_MEDICATION: ["DRUG"],
  SUPPLEMENT: ["SUPPLEMENT"],
  ALCOHOL: ["ALCOHOL"],
  OTHER: ["FOOD", "PLANT", "SUPPLEMENT"],
};

export const intakeKey = (id: string) => `intake:${id}`;
const INTAKE_KEY = /intake:([0-9a-f-]{36})/g;

/** Prises déclarées concernées par une alerte de sécurité (lues dans sa clé). */
export const intakeIdsOf = (findingKey: string) => [...new Set([...findingKey.matchAll(INTAKE_KEY)].map((match) => match[1]!))];

/** Libellé d'une prise dans les alertes : le médecin doit voir que ce n'est pas un médicament prescrit. */
export const intakeLabel = (name: string, category: IntakeCategory) => `${name} (${INTAKE_CATEGORY_LABELS[category]}, déclaré)`;

export type SubstanceCandidate = { id: string; name: string; synonyms: string[] };

/** Rapproche un nom saisi librement d'une substance connue : même nom ou même synonyme, sans tenir compte des accents ni de la casse. */
export const matchSubstance = (typed: string, candidates: readonly SubstanceCandidate[]): SubstanceCandidate | null => {
  const wanted = normalizeText(typed);
  if (!wanted) return null;
  return candidates.find((candidate) => [candidate.name, ...candidate.synonyms].some((name) => normalizeText(name) === wanted)) ?? null;
};

/* ---------- Alerte « interaction » du patient ---------- */

export type AlertSeverity = "LOW" | "MEDIUM" | "HIGH";
type Finding = Pick<SafetyFinding, "key" | "kind" | "severity" | "requiresJustification" | "medications" | "description" | "recommendation">;

/** Bloquante (contre-indication, allergie, doublon de substance) → haute ; précaution → moyenne ; à considérer, données insuffisantes → basse. */
export const interactionAlertSeverity = (findings: readonly Finding[]): AlertSeverity => {
  if (findings.some((finding) => finding.requiresJustification)) return "HIGH";
  if (findings.some((finding) => finding.severity === "PRECAUTION")) return "MEDIUM";
  return "LOW";
};

export type DesiredInteractionAlert = { severity: AlertSeverity; title: string; message: string; data: { keys: string[]; findings: Finding[] } };

const describe = (findings: readonly Finding[]): DesiredInteractionAlert => {
  const severity = interactionAlertSeverity(findings);
  const first = findings[0]!;
  const others = findings.length - 1;
  return {
    severity,
    title: findings.length === 1 ? `Interaction possible : ${first.medications.join(" + ")}` : `${findings.length} interactions possibles avec ce que le patient prend en plus`,
    message: `${first.description}${others > 0 ? ` (et ${others} autre${others > 1 ? "s" : ""})` : ""}`.slice(0, 500),
    data: { keys: findings.map((finding) => finding.key), findings: [...findings] },
  };
};

export type ActiveInteractionAlert = { id: string; status: "OPEN" | "ACKNOWLEDGED"; keys: string[] };

export type InteractionAlertPlan =
  | { action: "NONE" }
  | { action: "CREATE"; alert: DesiredInteractionAlert }
  | { action: "UPDATE"; id: string; alert: DesiredInteractionAlert; reopen: boolean }
  | { action: "RESOLVE"; id: string; reason: string };

/**
 * Une seule alerte « interaction » active par patient. Elle apparaît dès qu'une interaction nouvelle est détectée,
 * se met à jour (et se rouvre si le médecin l'avait prise en charge) quand une autre s'ajoute, et se lève seule quand il n'y en a plus.
 * Une interaction déjà examinée par le médecin (alerte clôturée par lui) ne relance pas d'alerte.
 */
export const planInteractionAlert = (input: { findings: readonly Finding[]; active: ActiveInteractionAlert | null; reviewedKeys: ReadonlySet<string> }): InteractionAlertPlan => {
  const { findings, active, reviewedKeys } = input;
  if (!active) {
    const fresh = findings.filter((finding) => !reviewedKeys.has(finding.key));
    return fresh.length ? { action: "CREATE", alert: describe(fresh) } : { action: "NONE" };
  }
  if (!findings.length) return { action: "RESOLVE", id: active.id, reason: "Plus d'interaction détectée : la prise ou le traitement en cause a été arrêté." };
  const known = new Set(active.keys);
  const added = findings.filter((finding) => !known.has(finding.key) && !reviewedKeys.has(finding.key));
  const pending = findings.filter((finding) => known.has(finding.key) || added.includes(finding));
  const unchanged = pending.length === active.keys.length && pending.every((finding) => known.has(finding.key));
  if (unchanged) return { action: "NONE" };
  if (!pending.length) return { action: "RESOLVE", id: active.id, reason: "Les interactions restantes ont déjà été examinées par le médecin." };
  return { action: "UPDATE", id: active.id, alert: describe(pending), reopen: added.length > 0 && active.status === "ACKNOWLEDGED" };
};
