import { createContext } from "react";

/** Titre de l'onglet en cours, fourni par TabStack sur Android : `Screen` y dessine l'en-tête (grand titre). */
export const ScreenTitle = createContext<string | null>(null);
