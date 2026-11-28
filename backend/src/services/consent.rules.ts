/**
 * Consentements du patient (cahier des charges F39), sans accès à la base.
 * (1) CARE : utilisation des données pour le suivi médical — obligatoire pour utiliser MedTrack ;
 * (2) RESEARCH : utilisation anonymisée pour les études sur la non-observance — facultative, révocable à tout moment.
 * Chaque accord ou retrait est une ligne datée avec la version du texte ; l'état courant est la dernière ligne par type.
 */

export type ConsentType = "CARE" | "RESEARCH";
export type ConsentAction = "GRANTED" | "REVOKED";
export type ConsentRow = { type: ConsentType; action: ConsentAction; textVersion: string; createdAt: Date };
export type ConsentStatus = { granted: boolean; version: string; at: Date } | null;
export type ConsentState = { care: ConsentStatus; research: ConsentStatus; careRequired: boolean; outdated: boolean };

/** Version du texte présenté au patient. Toute modification du texte change la version et redemande l'accord. */
// v2 (2026-11-28) : ajout du psychologue relié par le médecin ; les patients ayant accepté la v1 sont invités à relire le texte.
export const CONSENT_VERSION = "2026-11-v2";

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
  const outdated = Boolean(care?.granted && care.version !== version);
  return { care, research, careRequired: !care?.granted || outdated, outdated };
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
  for (const type of ["CARE", "RESEARCH"] as const) {
    const want = wanted[type];
    if (want === undefined) continue;
    const current = latest(rows, type);
    const unchanged = current && current.granted === want && (!want || current.version === version);
    if (!unchanged && (want || current?.granted)) changes.push({ type, action: want ? "GRANTED" : "REVOKED" });
  }
  return { ok: true, changes };
};
