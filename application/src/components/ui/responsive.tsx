import { useEffect, type ReactNode } from "react";
import { Platform, useWindowDimensions, View } from "react-native";
import * as ScreenOrientation from "expo-screen-orientation";

/**
 * Mise en page selon l'appareil.
 * - Téléphone (plus petit côté < 600 pt) : une colonne, pleine largeur, portrait.
 * - Tablette : marges plus larges, contenu centré ; deux colonnes dès que la largeur atteint 740 pt
 *   (iPad en portrait comme en paysage, tablettes Android).
 */
export const TABLET_MIN_SIDE = 600;
export const TWO_COLUMNS_MIN_WIDTH = 740;

export function useResponsive() {
  const { width, height } = useWindowDimensions();
  const isTablet = Math.min(width, height) >= TABLET_MIN_SIDE;
  const twoColumns = width >= TWO_COLUMNS_MIN_WIDTH;
  return {
    width,
    isTablet,
    twoColumns,
    /** Marge latérale de l'écran. */
    gutter: isTablet ? 28 : 16,
    /** Largeur maximale du contenu : au-delà, il est centré (lignes trop longues illisibles). */
    maxWidth: twoColumns ? 1180 : isTablet ? 720 : undefined,
    /** Espace entre les colonnes. */
    gap: isTablet ? 24 : 16,
  };
}

/** Téléphone : portrait uniquement. Tablette : toutes les orientations. */
export function useOrientationPolicy() {
  const { isTablet } = useResponsive();
  useEffect(() => {
    if (Platform.OS === "web") return;
    const change = isTablet ? ScreenOrientation.unlockAsync() : ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
    void change.catch(() => undefined);
  }, [isTablet]);
}

/** Hauteur de la marge haute d'un titre de section (SectionHeader, mt-7). */
const SECTION_TOP = 28;

/**
 * Deux colonnes côte à côte sur tablette, empilées (gauche puis droite) sur téléphone : l'ordre de lecture du
 * téléphone est conservé. `alignHeaders` remonte une colonne qui commence par un titre de section, pour que son
 * titre s'aligne sur le haut de l'autre colonne.
 */
export function Columns({ left, right, alignHeaders = "none", ratio = [1, 1] }: {
  left: ReactNode;
  right: ReactNode;
  alignHeaders?: "none" | "left" | "right";
  ratio?: [number, number];
}) {
  const { twoColumns, gap } = useResponsive();
  if (!twoColumns) return <>{left}{right}</>;
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", gap }}>
      <View style={{ flex: ratio[0], minWidth: 0, marginTop: alignHeaders === "left" ? -SECTION_TOP : 0 }}>{left}</View>
      <View style={{ flex: ratio[1], minWidth: 0, marginTop: alignHeaders === "right" ? -SECTION_TOP : 0 }}>{right}</View>
    </View>
  );
}
