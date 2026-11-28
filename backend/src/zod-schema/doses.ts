import { z } from "zod";

export const MAX_PLANNING_DAYS = 31;

export const doseParams = z.object({ patientId: z.string().trim().min(1) }).strict();

/** Période en dates locales du patient (incluses). Par défaut : hier → aujourd'hui + 13 jours. */
export const dosePlanningQuery = z.object({
  from: z.iso.date("Date de début invalide.").optional(),
  to: z.iso.date("Date de fin invalide.").optional(),
  includeCancelled: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
}).strict()
  .refine((data) => !data.from || !data.to || data.from <= data.to, { message: "La date de fin doit suivre la date de début.", path: ["to"] })
  .refine((data) => !data.from || !data.to || (Date.parse(data.to) - Date.parse(data.from)) / 86_400_000 < MAX_PLANNING_DAYS, { message: `${MAX_PLANNING_DAYS} jours au maximum.`, path: ["to"] });

export type DosePlanningQuery = z.infer<typeof dosePlanningQuery>;

export const REASON_CODES = ["FORGOT", "SIDE_EFFECT", "FEELS_BETTER", "FEELS_WORSE", "FEAR_SIDE_EFFECTS", "OUT_OF_STOCK", "NO_ACCESS", "SCHEDULE_HARD", "COST", "VOLUNTARY_STOP", "OTHER"] as const;

const reasonSchema = z.object({ code: z.enum(REASON_CODES), detail: z.string().trim().max(500).optional() }).strict();

export const doseResponseSchema = z.object({
  /** UUID créé par l'appareil : renvoyer la même réponse (réseau instable) n'a aucun effet. */
  eventId: z.uuid("Identifiant de réponse invalide."),
  doseId: z.string().trim().min(1),
  type: z.enum(["TAKEN", "NOT_TAKEN", "SNOOZED"]),
  deviceTime: z.iso.datetime({ offset: true, message: "Heure de l'appareil invalide." }),
  source: z.enum(["APP", "NOTIFICATION"]).default("APP"),
  reasons: z.array(reasonSchema).max(REASON_CODES.length).default([]),
}).strict()
  .refine((data) => data.type === "NOT_TAKEN" || data.reasons.length === 0, { message: "Les motifs ne concernent qu'une non-prise.", path: ["reasons"] })
  .refine((data) => new Set(data.reasons.map((reason) => reason.code)).size === data.reasons.length, { message: "Un même motif est saisi deux fois.", path: ["reasons"] })
  .refine((data) => data.reasons.every((reason) => reason.code !== "OTHER" || (reason.detail?.length ?? 0) >= 2), { message: "Précisez le motif « Autre ».", path: ["reasons"] });

export const doseResponsesBody = z.object({ responses: z.array(doseResponseSchema).min(1).max(50) }).strict();
export const timeZoneBody = z.object({ timeZone: z.string().trim().min(1).max(64) }).strict();

export type DoseResponseInput = z.infer<typeof doseResponseSchema>;
