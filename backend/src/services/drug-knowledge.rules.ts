import { normalizeText } from "../utils/text.js";

/**
 * Base documentaire des interactions (P4), sans accès base.
 * MedTrack n'invente aucune donnée : il importe ce qu'un professionnel a extrait d'une source réelle, puis une
 * seconde personne valide (double contrôle). La personne qui saisit ou modifie une entrée ne peut pas la valider.
 */

export type KnowledgeActor = { userId: string; isSuperadmin: boolean; isReferent: boolean };
export const canEditKnowledge = (actor: KnowledgeActor) => actor.isSuperadmin || actor.isReferent;

export type ReviewStatus = "PENDING_REVIEW" | "VALIDATED" | "REJECTED";

/** Refus éventuel d'une revue ; null si elle est permise. */
export const reviewRefusal = (actor: KnowledgeActor, entry: { createdByUserId: string | null; updatedByUserId: string | null }, next: ReviewStatus): string | null => {
  if (!canEditKnowledge(actor)) return "Seuls le superadmin et les référents pharmacovigilance relisent la base documentaire.";
  if (next === "VALIDATED" && (entry.createdByUserId === actor.userId || entry.updatedByUserId === actor.userId)) {
    return "Double contrôle : vous avez saisi ou modifié cette entrée, une autre personne doit la valider.";
  }
  return null;
};

export const SEVERITIES = ["CONTRAINDICATED", "NOT_RECOMMENDED", "PRECAUTION", "CONSIDER", "INSUFFICIENT_DATA"] as const;
export const INTERACTION_TYPES = ["PHARMACOKINETIC", "PHARMACODYNAMIC", "ADDITIVE_ADVERSE_EFFECT", "ABSORPTION", "METABOLISM", "ELIMINATION", "OTHER"] as const;
export type Severity = (typeof SEVERITIES)[number];
export type InteractionType = (typeof INTERACTION_TYPES)[number];

const SEVERITY_WORDS: Record<string, Severity> = {
  "contre-indiquee": "CONTRAINDICATED", "contre indiquee": "CONTRAINDICATED", "ci": "CONTRAINDICATED",
  "deconseillee": "NOT_RECOMMENDED", "association deconseillee": "NOT_RECOMMENDED",
  "precaution": "PRECAUTION", "precaution d'emploi": "PRECAUTION",
  "a prendre en compte": "CONSIDER", "a considerer": "CONSIDER",
  "donnees insuffisantes": "INSUFFICIENT_DATA",
};
const TYPE_WORDS: Record<string, InteractionType> = {
  "pharmacocinetique": "PHARMACOKINETIC", "pharmacodynamique": "PHARMACODYNAMIC", "effets indesirables additifs": "ADDITIVE_ADVERSE_EFFECT",
  "absorption": "ABSORPTION", "metabolisme": "METABOLISM", "elimination": "ELIMINATION", "autre": "OTHER",
};
/** Accepte le code (CONTRAINDICATED) ou le libellé français (« Contre-indiquée »). */
export const parseSeverity = (value: string): Severity | null => {
  const upper = value.trim().toUpperCase();
  if ((SEVERITIES as readonly string[]).includes(upper)) return upper as Severity;
  return SEVERITY_WORDS[normalizeText(value)] ?? null;
};
export const parseInteractionType = (value: string): InteractionType | null => {
  if (!value.trim()) return "OTHER";
  const upper = value.trim().toUpperCase();
  if ((INTERACTION_TYPES as readonly string[]).includes(upper)) return upper as InteractionType;
  return TYPE_WORDS[normalizeText(value)] ?? null;
};

/**
 * CSV simple (export tableur) : séparateur « ; » ou « , » détecté sur l'en-tête, guillemets doubles, "" pour un guillemet.
 * Renvoie l'en-tête normalisé et les lignes (numéro de ligne du fichier conservé pour les messages).
 */
export const parseCsv = (text: string): { header: string[]; rows: { line: number; cells: string[] }[] } => {
  const source = text.replace(/^﻿/, "");
  const firstLine = source.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const records: { line: number; cells: string[] }[] = [];
  let cells: string[] = []; let cell = ""; let quoted = false; let line = 1; let recordLine = 1;
  for (let i = 0; i < source.length; i++) {
    const char = source[i]!;
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') { cell += '"'; i++; }
      else if (char === '"') quoted = false;
      else { if (char === "\n") line++; cell += char; }
      continue;
    }
    if (char === '"' && cell === "") quoted = true;
    else if (char === delimiter) { cells.push(cell); cell = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i++;
      cells.push(cell); records.push({ line: recordLine, cells }); cells = []; cell = ""; line++; recordLine = line;
    } else cell += char;
  }
  if (cell !== "" || cells.length) { cells.push(cell); records.push({ line: recordLine, cells }); }
  const nonEmpty = records.filter((record) => record.cells.some((value) => value.trim() !== ""));
  const [head, ...rows] = nonEmpty;
  return { header: (head?.cells ?? []).map((value) => normalizeText(value).replace(/[\s-]+/g, "_")), rows };
};

/** Colonnes attendues (en-têtes en français, accents et majuscules indifférents). */
export const IMPORT_COLUMNS = ["substance_a", "substance_b", "classe_b", "gravite", "type", "description", "mecanisme", "consequence", "recommandation", "conditions"] as const;

export type ImportLookup = {
  /** Nom ou synonyme normalisé → identifiant de substance. */
  substances: Map<string, string>;
  /** Code ou nom normalisé → identifiant de classe thérapeutique. */
  classes: Map<string, string>;
  /** Paires déjà présentes en base : « a|b » (trié) ou « a|class:c ». */
  existing: Set<string>;
};

export type ImportRow = {
  line: number; ingredientAId: string; ingredientBId: string | null; classBId: string | null;
  severity: Severity; interactionType: InteractionType; description: string;
  mechanism: string | null; clinicalConsequence: string | null; recommendation: string | null; conditions: string | null;
};

export const importPairKey = (a: string, b: string | null, classId: string | null) => classId ? `${a}|class:${classId}` : [a, b!].sort().join("|");

/** Valide chaque ligne ; aucune n'est enregistrée tant que le fichier contient une erreur (l'import est tout ou rien). */
export const mapImportRows = (parsed: ReturnType<typeof parseCsv>, lookup: ImportLookup) => {
  const missing = ["substance_a", "gravite", "description"].filter((column) => !parsed.header.includes(column));
  if (missing.length) return { valid: [] as ImportRow[], errors: [{ line: 1, message: `Colonnes obligatoires absentes : ${missing.join(", ")}.` }], duplicates: [] as number[] };
  const col = (cells: string[], name: string) => (cells[parsed.header.indexOf(name)] ?? "").trim();
  const valid: ImportRow[] = []; const errors: { line: number; message: string }[] = []; const duplicates: number[] = [];
  const seen = new Set<string>();
  for (const { line, cells } of parsed.rows) {
    const nameA = col(cells, "substance_a"); const nameB = col(cells, "substance_b"); const className = col(cells, "classe_b");
    const problems: string[] = [];
    const a = lookup.substances.get(normalizeText(nameA));
    if (!nameA) problems.push("substance A manquante");
    else if (!a) problems.push(`substance A inconnue : « ${nameA} »`);
    if (Boolean(nameB) === Boolean(className)) problems.push("indiquez soit une substance B, soit une classe B");
    const b = nameB ? lookup.substances.get(normalizeText(nameB)) : null;
    if (nameB && !b) problems.push(`substance B inconnue : « ${nameB} »`);
    const classId = className ? lookup.classes.get(normalizeText(className)) : null;
    if (className && !classId) problems.push(`classe inconnue : « ${className} »`);
    if (a && b && a === b) problems.push("les deux substances sont identiques");
    const severity = parseSeverity(col(cells, "gravite"));
    if (!severity) problems.push(`gravité non reconnue : « ${col(cells, "gravite")} »`);
    const interactionType = parseInteractionType(col(cells, "type"));
    if (!interactionType) problems.push(`type non reconnu : « ${col(cells, "type")} »`);
    const description = col(cells, "description");
    if (!description) problems.push("description manquante");
    if (problems.length) { errors.push({ line, message: problems.join(" ; ") }); continue; }
    const key = importPairKey(a!, b ?? null, classId ?? null);
    if (seen.has(key) || lookup.existing.has(key)) { duplicates.push(line); continue; }
    seen.add(key);
    const optional = (name: string) => col(cells, name) || null;
    valid.push({ line, ingredientAId: a!, ingredientBId: b ?? null, classBId: classId ?? null, severity: severity!, interactionType: interactionType!, description,
      mechanism: optional("mecanisme"), clinicalConsequence: optional("consequence"), recommendation: optional("recommandation"), conditions: optional("conditions") });
  }
  return { valid, errors, duplicates };
};
