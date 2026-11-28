import { useSyncExternalStore } from "react";
import { isAnswerable, type Dose } from "./doses";

/** Nombre de prises à renseigner, affiché en badge sur l'onglet « Traitement ». */
let count = 0;
const listeners = new Set<() => void>();

export const updateDoseBadge = (doses: Dose[]) => {
  const next = doses.filter((dose) => isAnswerable(dose)).length;
  if (next === count) return;
  count = next;
  listeners.forEach((listener) => listener());
};

export const useDoseBadge = () => useSyncExternalStore(
  (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
  () => count,
  () => 0,
);
