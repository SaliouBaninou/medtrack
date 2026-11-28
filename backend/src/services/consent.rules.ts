/**
 * Consentements du patient (cahier des charges F39), sans accès à la base.
 * (1) CARE : utilisation des données pour le suivi médical — obligatoire pour utiliser MedTrack ;
 * (2) RESEARCH : utilisation anonymisée pour les études sur la non-observance — facultative, révocable à tout moment ;
 * (3) AI_ASSIST : assistant d'IA installé sur les serveurs de MedTrack, utilisé par l'équipe soignante (P5) — facultatif, révocable.
 * Chaque accord ou retrait est une ligne datée avec la version du texte ; l'état courant est la dernière ligne par type.
 */

export type ConsentType = "CARE" | "RESEARCH" | "AI_ASSIST";
export const CONSENT_TYPES = ["CARE", "RESEARCH", "AI_ASSIST"] as const;
export type ConsentAction = "GRANTED" | "REVOKED";
export type ConsentRow = { type: ConsentType; action: ConsentAction; textVersion: string; createdAt: Date };
export type ConsentStatus = { granted: boolean; version: string; at: Date } | null;
export type ConsentState = { care: ConsentStatus; research: ConsentStatus; aiAssist: ConsentStatus; careRequired: boolean; outdated: boolean };

/** Version du texte présenté au patient. Toute modification du texte change la version et redemande l'accord. */
// v2 (2026-11-28) : ajout du psychologue relié par le médecin ; les patients ayant accepté la v1 sont invités à relire le texte.
// v3 (2026-11-28) : ajout du consentement facultatif à l'assistant d'IA de l'équipe soignante (P5).
export const CONSENT_VERSION = "2026-11-v3";

export const CONSENT_TEXTS = {
  CARE: {
    title: "Suivi médical",
    required: true,
    body: "J’accepte que mes données de santé (profil, traitements, prises de médicaments, effets indésirables déclarés) soient enregistrées dans MedTrack et consultées par le médecin qui me suit, par les stagiaires qu’il m’affecte et par le psychologue qu’il me désigne, pour assurer mon suivi médical. Les notes de suivi psychologique ne sont accessibles qu’à mon médecin et à ce psychologue. Ce consentement est nécessaire pour utiliser l’application.",
  },
  RESEARCH: {
    title: "Études sur l’observance",
    required: false,
    body: "J’accepte que mes données, rendues anonymes (sans nom, contact ni identifiant), soient utilisées dans des études statistiques sur la non-observance des traitements. Ce choix est facultatif, n’a aucun effet sur mon suivi et peut être retiré à tout moment depuis mon profil.",
  },
  AI_ASSIST: {
    title: "Assistant d’IA de l’équipe soignante",
    required: false,
    body: "J’accepte que mon médecin, les stagiaires qu’il m’affecte et mon psychologue utilisent un assistant d’intelligence artificielle installé sur les serveurs de MedTrack pour résumer mon dossier et expliquer les alertes de sécurité de mes ordonnances. L’assistant ne reçoit ni mon nom, ni mes contacts, ni mes identifiants ; il ne décide rien et ne modifie jamais mon traitement : ses textes sont relus par l’équipe soignante. Ce choix est facultatif, n’a aucun effet sur mon suivi et peut être retiré à tout moment depuis mon profil.",
  },
} as const;

const latest = (rows: readonly ConsentRow[], type: ConsentType): ConsentStatus => {
  let last: ConsentRow | undefined;
  for (const row of rows) if (row.type === type && (!last || row.createdAt >= last.createdAt)) last = row;
  return last ? { granted: last.action === "GRANTED", version: last.textVersion, at: last.createdAt } : null;
};

/** État courant. Le suivi est requis s'il n'a jamais été accordé, ou accordé sur un texte plus ancien. */
export const consentState = (rows: readonly ConsentRow[], version = CONSENT_VERSION): ConsentState => {
  const care = latest(rows, "CARE");
  const research = latest(rows, "RESEARCH");
  const aiAssist = latest(rows, "AI_ASSIST");
  const outdated = Boolean(care?.granted && care.version !== version);
  return { care, research, aiAssist, careRequired: !care?.granted || outdated, outdated };
};

export type ConsentDecision =
  | { ok: true; changes: { type: ConsentType; action: ConsentAction }[] }
  | { ok: false; code: "CONSENT_VERSION_OUTDATED" | "CARE_CONSENT_REQUIRED" };

/**
 * Changement demandé par le patient. Seuls les vrais changements sont enregistrés (un accord répété n'ajoute rien,
 * sauf s'il porte sur une nouvelle version). Le retrait du suivi médical est refusé : il passe par la suppression du compte.
 */
export const decideConsentChange = (
  rows: readonly ConsentRow[],
  wanted: { [K in ConsentType]?: boolean | undefined },
  acceptedVersion: string,
  version = CONSENT_VERSION,
): ConsentDecision => {
  if (acceptedVersion !== version) return { ok: false, code: "CONSENT_VERSION_OUTDATED" };
  if (wanted.CARE === false) return { ok: false, code: "CARE_CONSENT_REQUIRED" };
  const changes: { type: ConsentType; action: ConsentAction }[] = [];
  for (const type of CONSENT_TYPES) {
    const want = wanted[type];
    if (want === undefined) continue;
    const current = latest(rows, type);
    const unchanged = current && current.granted === want && (!want || current.version === version);
    if (!unchanged && (want || current?.granted)) changes.push({ type, action: want ? "GRANTED" : "REVOKED" });
  }
  return { ok: true, changes };
};
