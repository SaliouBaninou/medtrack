import { z } from "zod";

export const appointmentTypes = ["CONSULTATION", "FOLLOW_UP", "LAB_TEST", "TREATMENT_RENEWAL", "PSYCHOLOGICAL", "OTHER"] as const;

export const appointmentPatientParams = z.object({ patientId: z.string().trim().min(1) }).strict();
export const appointmentParams = z.object({ patientId: z.string().trim().min(1), appointmentId: z.string().trim().min(1) }).strict();

export const createAppointmentSchema = z.object({
  type: z.enum(appointmentTypes),
  scheduledAt: z.iso.datetime("Date et heure invalides."),
  durationMinutes: z.number().int().min(5).max(480).default(30),
  location: z.string().trim().max(255).optional(),
  reason: z.string().trim().max(2000).optional(),
}).strict();

export const updateAppointmentSchema = z.object({
  type: z.enum(appointmentTypes).optional(),
  scheduledAt: z.iso.datetime("Date et heure invalides.").optional(),
  durationMinutes: z.number().int().min(5).max(480).optional(),
  location: z.string().trim().max(255).nullable().optional(),
  reason: z.string().trim().max(2000).nullable().optional(),
}).strict().refine((data) => Object.values(data).some((value) => value !== undefined), { message: "Modifiez au moins un champ." });

export const appointmentStatusSchema = z.object({
  status: z.enum(["COMPLETED", "MISSED", "CANCELLED"]),
  note: z.string().trim().max(1000).optional(),
}).strict();

export const agendaQuery = z.object({
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  status: z.enum(["SCHEDULED", "COMPLETED", "MISSED", "CANCELLED", "TO_CLOSE", "ALL"]).default("ALL"),
}).strict();

export type CreateAppointmentInput = z.infer<typeof createAppointmentSchema>;
export type UpdateAppointmentInput = z.infer<typeof updateAppointmentSchema>;
export type AgendaQuery = z.infer<typeof agendaQuery>;
