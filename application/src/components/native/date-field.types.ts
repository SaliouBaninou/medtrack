export type DateFieldProps = {
  label: string;
  /** Date choisie (AAAA-MM-JJ) ou null. */
  value: string | null;
  onChange: (value: string | null) => void;
  /** Date maximale autorisée (par défaut : aujourd'hui). */
  maximumDate?: Date;
};

export const toIsoDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
export const fromIsoDate = (value: string) => { const [y, m, d] = value.split("-").map(Number) as [number, number, number]; return new Date(y, m - 1, d, 12); };
export const formatIsoDate = (value: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" }).format(fromIsoDate(value));
