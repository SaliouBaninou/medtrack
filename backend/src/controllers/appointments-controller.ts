import type { Request, Response } from "express";
import { and, asc, eq, gte, lt, or, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { appointment, patient, user } from "../db/schema.js";
import type { AuthenticatedLocals } from "../middleware/authentication.js";
import { auditPatientRead, recordAudit } from "../services/audit.js";
import { canManageAppointment, decideTransition, evaluateAppointmentAlertSafely, needsClosing, type AppointmentStatus } from "../services/appointments.js";
import { loadDoctorProfile, loadPatientAccess, loadPsychologistProfile } from "../services/patient-access.js";
import { leavesCare } from "../services/care-status.rules.js";
import type { AgendaQuery, CreateAppointmentInput, UpdateAppointmentInput } from "../zod-schema/appointments.js";

type Locals = Partial<AuthenticatedLocals>;
const notFound = { success: false, message: "Patient introuvable ou non autorisé." };
const appointmentNotFound = { success: false, message: "Rendez-vous introuvable." };
const fail = (res: Response, message: string, error: unknown) => { console.error(message, error); return res.status(500).json({ success: false, message }); };
/** Petite tolérance pour une saisie « maintenant » : un rendez-vous ne se planifie pas dans le passé. */
const PAST_TOLERANCE_MS = 5 * 60_000;

const columns = {
  id: appointment.id, patientId: appointment.patientId, type: appointment.type, scheduledAt: appointment.scheduledAt, durationMinutes: appointment.durationMinutes,
  location: appointment.location, reason: appointment.reason, status: appointment.status, statusNote: appointment.statusNote,
  statusChangedAt: appointment.statusChangedAt, professionalUserId: appointment.professionalUserId, professionalName: user.name, createdAt: appointment.createdAt,
};

const audit = (res: Response<unknown, Locals>, patientId: string, etablissementId: string, action: string, entityId: string, metadata?: Record<string, unknown>) =>
  recordAudit({ actorUserId: res.locals.user!.id, actorRole: res.locals.user!.role ?? null, patientId, etablissementId, action, entityType: "APPOINTMENT", entityId, ...(metadata ? { metadata } : {}) });

/** Rendez-vous d'un patient : tous les professionnels autorisés et le patient lui-même (sans les notes de clôture). */
export const listPatientAppointments = async (req: Request<{ patientId: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["patient", "doctor", "intern", "psychologist"]);
    if (!access.allowed) return res.status(404).json(notFound);
    void auditPatientRead(access, res.locals.user, "APPOINTMENTS");
    const rows = await db.select(columns).from(appointment).innerJoin(user, eq(appointment.professionalUserId, user.id))
      .where(and(eq(appointment.patientId, access.patientId), access.etablissementFilter ? eq(appointment.etablissementId, access.etablissementFilter) : undefined))
      .orderBy(asc(appointment.scheduledAt));
    const now = new Date();
    const appointments = rows.map((row) => ({
      ...row, ...(access.as === "patient" ? { statusNote: null } : {}),
      needsClosing: needsClosing(row, now),
      canManage: access.as === "doctor" || access.as === "psychologist" ? canManageAppointment({ as: access.as, userId: res.locals.user!.id }, row) : false,
    }));
    return res.status(200).json({ success: true, appointments });
  } catch (error) {
    return fail(res, "Impossible de charger les rendez-vous.", error);
  }
};

export const createAppointment = async (req: Request<{ patientId: string }, {}, CreateAppointmentInput>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor", "psychologist"]);
    if (!access.allowed || (access.as !== "doctor" && access.as !== "psychologist")) return res.status(404).json(notFound);
    const body = req.body;
    if (access.as === "psychologist" && body.type !== "PSYCHOLOGICAL") return res.status(403).json({ success: false, message: "Un psychologue planifie uniquement des séances psychologiques." });
    const [target] = await db.select({ anonymizedAt: patient.anonymizedAt, careStatus: patient.careStatus }).from(patient).where(eq(patient.id, access.patientId)).limit(1);
    if (target?.anonymizedAt) return res.status(409).json({ success: false, message: "Ce patient a supprimé son compte." });
    if (target && leavesCare(target.careStatus)) return res.status(409).json({ success: false, code: "PATIENT_NOT_IN_CARE", message: "Ce patient n'est plus suivi (transfert, arrêt ou décès) : remettez-le en suivi actif avant de planifier un rendez-vous." });
    const scheduledAt = new Date(body.scheduledAt);
    if (scheduledAt.getTime() < Date.now() - PAST_TOLERANCE_MS) return res.status(400).json({ success: false, message: "Un rendez-vous ne peut pas être planifié dans le passé." });
    const actor = res.locals.user!.id;
    const [row] = await db.insert(appointment).values({
      patientId: access.patientId, etablissementId: access.etablissementId, professionalUserId: actor, createdByUserId: actor,
      type: body.type, scheduledAt, durationMinutes: body.durationMinutes, location: body.location || null, reason: body.reason || null,
    }).returning();
    await audit(res, access.patientId, access.etablissementId, "CREATE", row!.id);
    return res.status(201).json({ success: true, message: "Rendez-vous planifié.", appointment: row });
  } catch (error) {
    return fail(res, "Impossible de planifier le rendez-vous.", error);
  }
};

/** Charge un rendez-vous du patient que l'acteur peut gérer (médecin traitant : tous ; psychologue : ses séances). */
const loadManaged = async (req: Request<{ patientId: string; appointmentId: string }>, res: Response<unknown, Locals>) => {
  const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor", "psychologist"]);
  if (!access.allowed || (access.as !== "doctor" && access.as !== "psychologist")) { res.status(404).json(notFound); return null; }
  const [row] = await db.select().from(appointment)
    .where(and(eq(appointment.id, req.params.appointmentId), eq(appointment.patientId, access.patientId), eq(appointment.etablissementId, access.etablissementId))).limit(1);
  if (!row || !canManageAppointment({ as: access.as, userId: res.locals.user!.id }, row)) { res.status(404).json(appointmentNotFound); return null; }
  return { access, row };
};

/** Déplacer ou compléter un rendez-vous à venir. */
export const updateAppointment = async (req: Request<{ patientId: string; appointmentId: string }, {}, UpdateAppointmentInput>, res: Response<unknown, Locals>) => {
  try {
    const loaded = await loadManaged(req, res);
    if (!loaded) return;
    const { access, row } = loaded;
    if (row.status !== "SCHEDULED") return res.status(409).json({ success: false, message: "Seul un rendez-vous à venir peut être modifié." });
    const body = req.body;
    if (access.as === "psychologist" && body.type && body.type !== "PSYCHOLOGICAL") return res.status(403).json({ success: false, message: "Un psychologue planifie uniquement des séances psychologiques." });
    const scheduledAt = body.scheduledAt ? new Date(body.scheduledAt) : undefined;
    if (scheduledAt && scheduledAt.getTime() < Date.now() - PAST_TOLERANCE_MS) return res.status(400).json({ success: false, message: "Un rendez-vous ne peut pas être déplacé dans le passé." });
    const [updated] = await db.update(appointment).set({
      ...(body.type ? { type: body.type } : {}), ...(scheduledAt ? { scheduledAt } : {}), ...(body.durationMinutes ? { durationMinutes: body.durationMinutes } : {}),
      ...(body.location !== undefined ? { location: body.location || null } : {}), ...(body.reason !== undefined ? { reason: body.reason || null } : {}),
      updatedAt: new Date(),
    }).where(eq(appointment.id, row.id)).returning();
    await audit(res, access.patientId, access.etablissementId, scheduledAt ? "RESCHEDULE" : "UPDATE", row.id, scheduledAt ? { from: row.scheduledAt.toISOString(), to: scheduledAt.toISOString() } : undefined);
    return res.status(200).json({ success: true, message: scheduledAt ? "Rendez-vous déplacé." : "Rendez-vous modifié.", appointment: updated });
  } catch (error) {
    return fail(res, "Impossible de modifier le rendez-vous.", error);
  }
};

/** Clôture (honoré / manqué), correction d'une clôture, ou annulation. Met à jour l'alerte « rendez-vous manqué ». */
export const updateAppointmentStatus = async (req: Request<{ patientId: string; appointmentId: string }, {}, { status: "COMPLETED" | "MISSED" | "CANCELLED"; note?: string }>, res: Response<unknown, Locals>) => {
  try {
    const loaded = await loadManaged(req, res);
    if (!loaded) return;
    const { access, row } = loaded;
    const now = new Date();
    const decision = decideTransition({ from: row.status as AppointmentStatus, to: req.body.status, scheduledAt: row.scheduledAt, now });
    if (!decision.ok) return res.status(409).json({ success: false, message: decision.message });
    const note = req.body.note?.trim() || null;
    if (decision.noteRequired && (!note || note.length < 3)) return res.status(400).json({ success: false, message: req.body.status === "CANCELLED" ? "Indiquez le motif de l'annulation." : "Indiquez le motif de la correction." });
    await db.update(appointment).set({ status: req.body.status, statusNote: note, statusChangedAt: now, statusChangedByUserId: res.locals.user!.id, updatedAt: now }).where(eq(appointment.id, row.id));
    await audit(res, access.patientId, access.etablissementId, `STATUS_${req.body.status}`, row.id, { from: row.status });
    if (req.body.status !== "CANCELLED") await evaluateAppointmentAlertSafely(access.patientId);
    const messages = { COMPLETED: "Rendez-vous honoré.", MISSED: "Rendez-vous manqué enregistré.", CANCELLED: "Rendez-vous annulé." } as const;
    return res.status(200).json({ success: true, message: messages[req.body.status] });
  } catch (error) {
    return fail(res, "Impossible de changer le statut du rendez-vous.", error);
  }
};

/**
 * Agenda du professionnel connecté. Médecin : ses rendez-vous et ceux des patients qu'il suit (y compris les séances
 * de leur psychologue). Psychologue : ses séances. `TO_CLOSE` : rendez-vous passés non clôturés, quelle que soit la période.
 */
export const getAgenda = async (_req: Request, res: Response<unknown, Locals & { validatedQuery?: AgendaQuery }>) => {
  try {
    const me = res.locals.user!.id;
    const roles = String(res.locals.user!.role ?? "").split(",").map((role) => role.trim());
    const doctorProfile = roles.includes("medecin") ? await loadDoctorProfile(me) : null;
    const psychologistProfile = !doctorProfile && roles.includes("psychologue") ? await loadPsychologistProfile(me) : null;
    const profile = doctorProfile ?? psychologistProfile;
    if (!profile || profile.status !== "active") return res.status(403).json({ success: false, message: "Un profil médecin ou psychologue actif est requis." });

    const query = res.locals.validatedQuery!;
    const now = new Date();
    const scope = doctorProfile
      ? and(eq(appointment.etablissementId, doctorProfile.etablissementId), or(eq(appointment.professionalUserId, me), eq(patient.doctorId, doctorProfile.id)))
      : and(eq(appointment.etablissementId, profile.etablissementId), eq(appointment.professionalUserId, me));
    const toClose = and(eq(appointment.status, "SCHEDULED"), sql`${appointment.scheduledAt} + make_interval(mins => ${appointment.durationMinutes}) < ${now.toISOString()}::timestamptz`);
    const period = query.status === "TO_CLOSE" ? toClose : and(
      query.from ? gte(appointment.scheduledAt, new Date(query.from)) : undefined,
      query.to ? lt(appointment.scheduledAt, new Date(query.to)) : undefined,
      query.status !== "ALL" ? eq(appointment.status, query.status) : undefined,
    );
    const rows = await db.select({ ...columns, patientName: sql<string>`patient_user.name` }).from(appointment)
      .innerJoin(user, eq(appointment.professionalUserId, user.id))
      .innerJoin(patient, eq(appointment.patientId, patient.id))
      .innerJoin(sql`"user" patient_user`, sql`patient_user.id = ${patient.userId}`)
      .where(and(scope, period)).orderBy(asc(appointment.scheduledAt)).limit(500);
    const [counts] = await db.select({
      toClose: sql<number>`count(*) FILTER (WHERE ${toClose})::int`,
      upcoming7: sql<number>`count(*) FILTER (WHERE ${appointment.status} = 'SCHEDULED' AND ${appointment.scheduledAt} >= ${now.toISOString()}::timestamptz AND ${appointment.scheduledAt} < ${new Date(now.getTime() + 7 * 86_400_000).toISOString()}::timestamptz)::int`,
      missed30: sql<number>`count(*) FILTER (WHERE ${appointment.status} = 'MISSED' AND ${appointment.scheduledAt} >= ${new Date(now.getTime() - 30 * 86_400_000).toISOString()}::timestamptz)::int`,
    }).from(appointment).innerJoin(patient, eq(appointment.patientId, patient.id)).where(scope);
    return res.status(200).json({
      success: true,
      counts: counts ?? { toClose: 0, upcoming7: 0, missed30: 0 },
      appointments: rows.map((row) => ({ ...row, needsClosing: needsClosing(row, now), canManage: doctorProfile ? true : canManageAppointment({ as: "psychologist", userId: me }, row) })),
    });
  } catch (error) {
    return fail(res, "Impossible de charger l'agenda.", error);
  }
};
