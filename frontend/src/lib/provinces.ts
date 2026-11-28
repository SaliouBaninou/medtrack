/** Provinces du Gabon (codes identiques à ceux de l'API). */
export const PROVINCES = ["ESTUAIRE", "HAUT_OGOOUE", "MOYEN_OGOOUE", "NGOUNIE", "NYANGA", "OGOOUE_IVINDO", "OGOOUE_LOLO", "OGOOUE_MARITIME", "WOLEU_NTEM"] as const
export type Province = (typeof PROVINCES)[number]

export const provinceLabels: Record<Province | "NON_RENSEIGNEE", string> = {
  ESTUAIRE: "Estuaire",
  HAUT_OGOOUE: "Haut-Ogooué",
  MOYEN_OGOOUE: "Moyen-Ogooué",
  NGOUNIE: "Ngounié",
  NYANGA: "Nyanga",
  OGOOUE_IVINDO: "Ogooué-Ivindo",
  OGOOUE_LOLO: "Ogooué-Lolo",
  OGOOUE_MARITIME: "Ogooué-Maritime",
  WOLEU_NTEM: "Woleu-Ntem",
  NON_RENSEIGNEE: "Province non renseignée",
}
