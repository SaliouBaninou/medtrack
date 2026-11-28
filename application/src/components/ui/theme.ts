/**
 * Couleurs de l'application patient. Une seule source pour les composants natifs (onglets, en-têtes, SwiftUI, Compose)
 * qui ne lisent pas les classes NativeWind.
 */
export const colors = {
  background: "#f2f6f4",
  surface: "#f8faf9",
  card: "#ffffff",
  cardHover: "#f9fcfb",
  ink: "#13302a",
  muted: "#5a7068",
  faint: "#7a8f87",
  separator: "#e3ebe7",
  primary: "#0a7a6a",
  primaryDark: "#075a51",
  primarySoft: "#e2f3ec",
  gradientStart: "#0a7a6a",
  gradientEnd: "#065c50",
  success: "#12805c",
  successSoft: "#e6f7ee",
  accent: "#c27a15",
  accentSoft: "#fff3e0",
  indigo: "#4c5ea3",
  indigoSoft: "#eceffd",
  danger: "#b42318",
  dangerSoft: "#fdecea",
  warning: "#9a6514",
  warningSoft: "#fff4df",
} as const;

export type Tone = "primary" | "accent" | "indigo" | "danger" | "neutral";

export const tones: Record<Tone, { fg: string; bg: string }> = {
  primary: { fg: colors.primary, bg: colors.primarySoft },
  accent: { fg: "#8a5a10", bg: colors.accentSoft },
  indigo: { fg: colors.indigo, bg: colors.indigoSoft },
  danger: { fg: colors.danger, bg: colors.dangerSoft },
  neutral: { fg: colors.muted, bg: "#eef2f0" },
};
