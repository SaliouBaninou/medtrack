/** Minuscules, sans accents ni espaces superflus : sert à comparer des noms de substances saisis librement. */
export const normalizeText = (value: string) =>
  value.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().replace(/\s+/g, " ").toLocaleLowerCase("fr");
