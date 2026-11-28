import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { cachedGet } from "./offline-store";
import { resourcePaths } from "./offline-resources";

export type CareTeam = {
  code: string;
  fileNumber: string | null;
  etablissement: { name: string; city: string | null; address: string; phone: string } | null;
  doctor: { name: string; specialty: string | null; department: string | null } | null;
  psychologist: { name: string; title: string | null } | null;
};

/** Code MedTrack et équipe de soins, gardés sur le téléphone pour l'usage hors connexion (null tant que rien n'est connu). */
export function useCareTeam() {
  const [team, setTeam] = useState<CareTeam | null>(null);
  useFocusEffect(useCallback(() => {
    let current = true;
    void cachedGet<CareTeam>(resourcePaths.careTeam()).then((result) => { if (current) setTeam(result.data); }).catch(() => undefined);
    return () => { current = false; };
  }, []));
  return team;
}

/** Groupe les chiffres par paires pour la lecture à voix haute et à l'accueil : MT-000042 → « MT 00 00 42 ». */
export const spokenCode = (code: string) => code.replace("-", " ").replace(/(\d{2})(?=\d)/g, "$1 ");
