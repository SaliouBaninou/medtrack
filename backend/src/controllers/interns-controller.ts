import type { Request, Response } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { and, count, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { account as authAccount, doctor, etablissement, hospitalAdmin, intern, patient, patientAssignment, user } from "../db/schema.js";
import { sendAccountInvitationEmail } from "../resend/email.js";
import { auth } from "../lib/auth.js";
import type { AuthenticatedLocals } from "../middleware/authentication.js";
import { loadDoctorProfile, loadPatientAccess } from "../services/patient-access.js";
import type { CreateInternInput, InternFilterInput, UpdateInternInput } from "../zod-schema/interns.js";

type Locals = Partial<AuthenticatedLocals>;
type InternLocals = Locals & { validatedQuery?: InternFilterInput };

const isUniqueViolation = (error: unknown) =>
  typeof error === "object" && error !== null && "cause" in error &&
  typeof error.cause === "object" && error.cause !== null &&
  "code" in error.cause && error.cause.code === "23505";

const getAdminHospital = async (userId: string) => {
  const [profile] = await db.select({ etablissementId: hospitalAdmin.etablissementId })
    .from(hospitalAdmin).where(eq(hospitalAdmin.userId, userId)).limit(1);
  return profile;
};

const noHospital = { success: false, message: "Aucun établissement n'est associé à ce compte administrateur." };
const notManaged = { success: false, message: "Ce stagiaire n'appartient pas à votre établissement ou n'existe pas." };
const patientNotFound = { success: false, message: "Patient introuvable ou non suivi par vous." };

const activePatientsCount = sql<number>`(select count(*)::int from ${patientAssignment} where ${patientAssignment.internId} = ${intern.id} and ${patientAssignment.endedAt} is null)`;

/* ---------- Administration (admin d'établissement) ---------- */

export const getInterns = async (_req: Request, res: Response<unknown, InternLocals>) => {
  try {
    const hospital = await getAdminHospital(res.locals.user!.id);
    if (!hospital) return res.status(403).json(noHospital);
    const { page, limit, search } = res.locals.validatedQuery!;
    const searchFilter = search
      ? or(ilike(user.name, `%${search}%`), ilike(user.email, `%${search}%`), ilike(intern.trainingLevel, `%${search}%`), ilike(intern.department, `%${search}%`))
      : undefined;
    const filters = and(eq(intern.etablissementId, hospital.etablissementId), searchFilter);
    const [total] = await db.select({ total: count() }).from(intern).innerJoin(user, eq(intern.userId, user.id)).where(filters);
    const rows = await db.select({
      intern: {
        id: intern.id, userId: intern.userId, trainingLevel: intern.trainingLevel, department: intern.department,
        phone: intern.phone, status: intern.status, etablissementId: intern.etablissementId, created_at: intern.created_at,
      },
      activePatients: activePatientsCount,
      user: { id: user.id, name: user.name, email: user.email },
    }).from(intern).innerJoin(user, eq(intern.userId, user.id)).where(filters)
      .orderBy(user.name).limit(limit).offset((page - 1) * limit);
    const [hospitalInfo] = await db.select({ id: etablissement.id, name: etablissement.name })
      .from(etablissement).where(eq(etablissement.id, hospital.etablissementId)).limit(1);
    const totalItems = Number(total?.total ?? 0);
    return res.status(200).json({
      success: true,
      interns: rows.map((row) => ({ ...row.intern, activePatients: row.activePatients, user: row.user })),
      etablissement: hospitalInfo ?? null,
      pagination: { currentPage: page, perPage: limit, totalItems, totalPages: Math.ceil(totalItems / limit) },
    });
  } catch (error) {
    console.error("Erreur récupération des stagiaires :", error);
    return res.status(500).json({ success: false, message: "Une erreur est survenue lors de la récupération des stagiaires." });
  }
};

/**
 * L'administrateur crée le compte du stagiaire (nom + e-mail) : le compte est créé sans mot de passe et une invitation est envoyée.
 * Si l'adresse correspond déjà à un compte sans profil professionnel ni dossier patient, ce compte est rattaché.
 */
export const createIntern = async (req: Request<{}, {}, CreateInternInput>, res: Response<unknown, Locals>) => {
  let createdUserId: string | null = null;
  try {
    const hospital = await getAdminHospital(res.locals.user!.id);
    if (!hospital) return res.status(403).json(noHospital);
    const { name, email } = req.body;

    const [existing] = await db.select({ id: user.id, role: user.role }).from(user).where(eq(user.email, email)).limit(1);
    if (existing) {
      if (!([null, "patient", "stagiaire"].includes(existing.role))) {
        return res.status(409).json({ success: false, message: "Cette adresse appartient déjà à un compte professionnel (médecin ou administrateur)." });
      }
      const [patientProfile] = await db.select({ id: patient.id }).from(patient).where(eq(patient.userId, existing.id)).limit(1);
      if (patientProfile) {
        return res.status(409).json({ success: false, message: "Cette adresse est celle d'un compte patient. Utilisez l'adresse professionnelle du stagiaire." });
      }
    } else {
      // Appel serveur sans en-têtes : Better Auth l'autorise sans session et le compte est créé sans mot de passe.
      const created = await auth.api.createUser({ body: { email, name, role: "stagiaire" } });
      createdUserId = created.user.id;
    }
    const userId = existing?.id ?? createdUserId!;

    const [profile] = await db.insert(intern).values({
      userId,
      etablissementId: hospital.etablissementId,
      trainingLevel: req.body.trainingLevel,
      department: req.body.department,
      phone: req.body.phone || null,
      status: req.body.status,
      previousRole: existing?.role ?? "patient",
    }).returning();
    if (!profile) throw new Error("La création du profil stagiaire n'a retourné aucune ligne.");

    if (existing && existing.role !== "stagiaire") {
      try {
        await auth.api.setRole({ body: { userId, role: "stagiaire" }, headers: fromNodeHeaders(req.headers) });
      } catch (roleError) {
        await db.delete(intern).where(eq(intern.id, profile.id));
        throw roleError;
      }
    }

    let invitationSent = false;
    if (createdUserId) {
      invitationSent = await sendInvitation(email, name, hospital.etablissementId);
    }
    const message = createdUserId
      ? invitationSent ? `Compte créé. Une invitation a été envoyée à ${email}.` : "Compte créé, mais l'invitation n'a pas pu être envoyée : utilisez « Renvoyer l'invitation »."
      : "Le compte existant a été rattaché comme stagiaire.";
    return res.status(201).json({ success: true, message, intern: profile, accountCreated: Boolean(createdUserId), invitationSent });
  } catch (error) {
    // Ne pas laisser un compte sans profil si la suite a échoué.
    if (createdUserId) await db.delete(user).where(eq(user.id, createdUserId)).catch(() => undefined);
    if (isUniqueViolation(error)) return res.status(409).json({ success: false, message: "Ce compte possède déjà un profil stagiaire." });
    console.error("Erreur création stagiaire :", error);
    return res.status(500).json({ success: false, message: "Une erreur est survenue lors de la création du stagiaire." });
  }
};

const sendInvitation = async (email: string, name: string, etablissementId: string) => {
  try {
    const [hospitalInfo] = await db.select({ name: etablissement.name }).from(etablissement).where(eq(etablissement.id, etablissementId)).limit(1);
    await sendAccountInvitationEmail({ to: email, name, roleLabel: "stagiaire", etablissementName: hospitalInfo?.name ?? "votre établissement" });
    return true;
  } catch (error) {
    console.error("Erreur envoi invitation stagiaire :", error);
    return false;
  }
};

/** Renvoie l'invitation tant que le stagiaire n'a pas choisi de mot de passe. */
export const resendInternInvitation = async (req: Request<{ id: string }>, res: Response<unknown, Locals>) => {
  try {
    const profile = await getManagedIntern(req.params.id, res.locals.user!.id);
    if (!profile) return res.status(404).json(notManaged);
    const [account] = await db.select({ email: user.email, name: user.name }).from(user).where(eq(user.id, profile.userId)).limit(1);
    if (!account) return res.status(404).json(notManaged);
    const [credential] = await db.select({ id: authAccount.id }).from(authAccount)
      .where(and(eq(authAccount.userId, profile.userId), eq(authAccount.providerId, "credential"))).limit(1);
    if (credential) return res.status(409).json({ success: false, message: "Ce stagiaire a déjà activé son compte. Il peut utiliser « Mot de passe oublié » s'il a perdu son mot de passe." });
    const sent = await sendInvitation(account.email, account.name, profile.etablissementId);
    if (!sent) return res.status(502).json({ success: false, message: "L'e-mail d'invitation n'a pas pu être envoyé. Vérifiez la configuration de l'envoi d'e-mails." });
    return res.status(200).json({ success: true, message: `Invitation renvoyée à ${account.email}.` });
  } catch (error) {
    console.error("Erreur renvoi invitation stagiaire :", error);
    return res.status(500).json({ success: false, message: "Impossible de renvoyer l'invitation." });
  }
};

const getManagedIntern = async (internId: string, adminUserId: string) => {
  const hospital = await getAdminHospital(adminUserId);
  if (!hospital) return null;
  const [profile] = await db.select().from(intern)
    .where(and(eq(intern.id, internId), eq(intern.etablissementId, hospital.etablissementId))).limit(1);
  return profile ?? null;
};

export const updateIntern = async (req: Request<{ id: string }, {}, UpdateInternInput>, res: Response<unknown, Locals>) => {
  try {
    const profile = await getManagedIntern(req.params.id, res.locals.user!.id);
    if (!profile) return res.status(404).json(notManaged);
    const [updated] = await db.update(intern).set({
      trainingLevel: req.body.trainingLevel, department: req.body.department,
      phone: req.body.phone || null, status: req.body.status, updated_at: new Date(),
    }).where(eq(intern.id, profile.id)).returning();
    return res.status(200).json({ success: true, message: "Profil stagiaire modifié.", intern: updated });
  } catch (error) {
    console.error("Erreur modification stagiaire :", error);
    return res.status(500).json({ success: false, message: "Impossible de modifier ce stagiaire." });
  }
};

/** Fin de stage : le profil passe inactif et toutes ses affectations en cours sont clôturées (l'historique est conservé). */
export const deactivateIntern = async (req: Request<{ id: string }>, res: Response<unknown, Locals>) => {
  try {
    const profile = await getManagedIntern(req.params.id, res.locals.user!.id);
    if (!profile) return res.status(404).json(notManaged);
    const now = new Date();
    await db.batch([
      db.update(patientAssignment).set({ endedAt: now, endedByUserId: res.locals.user!.id })
        .where(and(eq(patientAssignment.internId, profile.id), isNull(patientAssignment.endedAt))),
      db.update(intern).set({ status: "inactive", updated_at: now }).where(eq(intern.id, profile.id)),
    ]);
    return res.status(200).json({ success: true, message: "Stage clôturé : le stagiaire n'a plus accès à aucun patient." });
  } catch (error) {
    console.error("Erreur désactivation stagiaire :", error);
    return res.status(500).json({ success: false, message: "Impossible de clôturer ce stage." });
  }
};

/* ---------- Médecin : affectation de ses patients ---------- */

/** « Mes stagiaires » : uniquement ceux à qui ce médecin a confié au moins un patient. Les autres ne sont pas listés. */
export const getMyInterns = async (_req: Request, res: Response<unknown, Locals>) => {
  try {
    const profile = await loadDoctorProfile(res.locals.user!.id);
    if (!profile || profile.status !== "active") return res.status(403).json({ success: false, message: "Un profil médecin actif est requis." });
    const myActivePatients = sql<number>`(select count(*)::int from ${patientAssignment} where ${patientAssignment.internId} = ${intern.id} and ${patientAssignment.assignedByDoctorId} = ${profile.id} and ${patientAssignment.endedAt} is null)`;
    const rows = await db.select({ id: intern.id, trainingLevel: intern.trainingLevel, department: intern.department, name: user.name, email: user.email, myActivePatients })
      .from(intern).innerJoin(user, eq(intern.userId, user.id))
      .where(and(eq(intern.etablissementId, profile.etablissementId), eq(intern.status, "active"), sql`${myActivePatients} > 0`))
      .orderBy(user.name);
    return res.status(200).json({ success: true, interns: rows });
  } catch (error) {
    console.error("Erreur liste de mes stagiaires :", error);
    return res.status(500).json({ success: false, message: "Impossible de charger vos stagiaires." });
  }
};

/** Retrouve un stagiaire actif de l'établissement par son adresse e-mail exacte (pas de recherche partielle). */
export const lookupInternByEmail = async (_req: Request, res: Response<unknown, Locals & { validatedQuery?: { email: string } }>) => {
  try {
    const profile = await loadDoctorProfile(res.locals.user!.id);
    if (!profile || profile.status !== "active") return res.status(403).json({ success: false, message: "Un profil médecin actif est requis." });
    const myActivePatients = sql<number>`(select count(*)::int from ${patientAssignment} where ${patientAssignment.internId} = ${intern.id} and ${patientAssignment.assignedByDoctorId} = ${profile.id} and ${patientAssignment.endedAt} is null)`;
    const [found] = await db.select({ id: intern.id, trainingLevel: intern.trainingLevel, department: intern.department, name: user.name, email: user.email, myActivePatients })
      .from(intern).innerJoin(user, eq(intern.userId, user.id))
      .where(and(eq(user.email, res.locals.validatedQuery!.email), eq(intern.etablissementId, profile.etablissementId), eq(intern.status, "active"))).limit(1);
    if (!found) return res.status(404).json({ success: false, message: "Aucun stagiaire actif de votre établissement n'a cette adresse e-mail." });
    return res.status(200).json({ success: true, intern: found });
  } catch (error) {
    console.error("Erreur recherche stagiaire par e-mail :", error);
    return res.status(500).json({ success: false, message: "Impossible de rechercher ce stagiaire." });
  }
};

export const getPatientAssignments = async (req: Request<{ patientId: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor"]);
    if (!access.allowed) return res.status(404).json(patientNotFound);
    const rows = await db.select({
      id: patientAssignment.id, internId: patientAssignment.internId, startedAt: patientAssignment.startedAt, endedAt: patientAssignment.endedAt,
      internName: user.name, internEmail: user.email, trainingLevel: intern.trainingLevel,
    }).from(patientAssignment)
      .innerJoin(intern, eq(patientAssignment.internId, intern.id))
      .innerJoin(user, eq(intern.userId, user.id))
      .where(and(eq(patientAssignment.patientId, access.patientId), eq(patientAssignment.etablissementId, access.etablissementId!)))
      .orderBy(desc(patientAssignment.startedAt));
    return res.status(200).json({ success: true, assignments: rows });
  } catch (error) {
    console.error("Erreur liste affectations :", error);
    return res.status(500).json({ success: false, message: "Impossible de charger les affectations." });
  }
};

export const createPatientAssignment = async (req: Request<{ patientId: string }, {}, { internId: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor"]);
    if (!access.allowed || access.as !== "doctor") return res.status(404).json(patientNotFound);
    const [target] = await db.select({ id: intern.id }).from(intern)
      .where(and(eq(intern.id, req.body.internId), eq(intern.etablissementId, access.etablissementId), eq(intern.status, "active"))).limit(1);
    if (!target) return res.status(400).json({ success: false, message: "Ce stagiaire n'est pas actif dans votre établissement." });
    const [created] = await db.insert(patientAssignment).values({
      patientId: access.patientId, internId: target.id, etablissementId: access.etablissementId, assignedByDoctorId: access.doctorId,
    }).returning();
    return res.status(201).json({ success: true, message: "Patient affecté au stagiaire.", assignment: created });
  } catch (error) {
    if (isUniqueViolation(error)) return res.status(409).json({ success: false, message: "Ce patient est déjà affecté à ce stagiaire." });
    console.error("Erreur création affectation :", error);
    return res.status(500).json({ success: false, message: "Impossible d'affecter ce patient." });
  }
};

export const endPatientAssignment = async (req: Request<{ patientId: string; assignmentId: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor"]);
    if (!access.allowed || access.as !== "doctor") return res.status(404).json(patientNotFound);
    const [ended] = await db.update(patientAssignment).set({ endedAt: new Date(), endedByUserId: res.locals.user!.id })
      .where(and(
        eq(patientAssignment.id, req.params.assignmentId),
        eq(patientAssignment.patientId, access.patientId),
        eq(patientAssignment.etablissementId, access.etablissementId),
        isNull(patientAssignment.endedAt),
      )).returning({ id: patientAssignment.id });
    if (!ended) return res.status(404).json({ success: false, message: "Affectation introuvable ou déjà terminée." });
    return res.status(200).json({ success: true, message: "Affectation terminée." });
  } catch (error) {
    console.error("Erreur fin d'affectation :", error);
    return res.status(500).json({ success: false, message: "Impossible de terminer cette affectation." });
  }
};

/* ---------- Médecin : affectation groupée depuis la fiche d'un stagiaire ---------- */

/** Stagiaire actif de l'établissement du médecin, ou null. */
const loadInternForDoctor = async (internId: string, doctorUserId: string) => {
  const doctorProfile = await loadDoctorProfile(doctorUserId);
  if (!doctorProfile || doctorProfile.status !== "active") return null;
  const [target] = await db.select({ id: intern.id, name: user.name, trainingLevel: intern.trainingLevel, department: intern.department })
    .from(intern).innerJoin(user, eq(intern.userId, user.id))
    .where(and(eq(intern.id, internId), eq(intern.etablissementId, doctorProfile.etablissementId), eq(intern.status, "active"))).limit(1);
  return target ? { doctor: doctorProfile, intern: target } : null;
};

const internNotFound = { success: false, message: "Stagiaire introuvable ou inactif dans votre établissement." };

/** Patients du médecin actuellement confiés à ce stagiaire (affectations faites par ce médecin, patient toujours suivi par lui). */
export const getInternAssignmentsForDoctor = async (req: Request<{ internId: string }>, res: Response<unknown, Locals>) => {
  try {
    const context = await loadInternForDoctor(req.params.internId, res.locals.user!.id);
    if (!context) return res.status(404).json(internNotFound);
    const rows = await db.select({
      id: patientAssignment.id, patientId: patient.id, startedAt: patientAssignment.startedAt,
      patientName: user.name, patientEmail: user.email, phone: patient.phone,
    }).from(patientAssignment)
      .innerJoin(patient, eq(patientAssignment.patientId, patient.id))
      .innerJoin(user, eq(patient.userId, user.id))
      .where(and(
        eq(patientAssignment.internId, context.intern.id),
        eq(patientAssignment.assignedByDoctorId, context.doctor.id),
        eq(patient.doctorId, context.doctor.id),
        eq(patient.etablissementId, context.doctor.etablissementId),
        isNull(patientAssignment.endedAt),
      ))
      .orderBy(user.name);
    return res.status(200).json({ success: true, intern: context.intern, assignments: rows });
  } catch (error) {
    console.error("Erreur affectations du stagiaire :", error);
    return res.status(500).json({ success: false, message: "Impossible de charger les patients de ce stagiaire." });
  }
};

/** Affecte plusieurs patients du médecin à un stagiaire en une fois. Les patients déjà affectés sont ignorés. */
export const assignPatientsToIntern = async (req: Request<{ internId: string }, {}, { patientIds: string[] }>, res: Response<unknown, Locals>) => {
  try {
    const context = await loadInternForDoctor(req.params.internId, res.locals.user!.id);
    if (!context) return res.status(404).json(internNotFound);
    const requested = [...new Set(req.body.patientIds)];
    // Même règle que patient-access : seuls les patients que ce médecin suit, dans son établissement.
    const followed = await db.select({ id: patient.id }).from(patient)
      .where(and(inArray(patient.id, requested), eq(patient.doctorId, context.doctor.id), eq(patient.etablissementId, context.doctor.etablissementId)));
    const followedIds = followed.map((row) => row.id);
    const refused = requested.filter((id) => !followedIds.includes(id));
    if (refused.length > 0) {
      return res.status(403).json({ success: false, message: "Certains patients ne sont pas suivis par vous : aucune affectation n'a été faite.", refusedPatientIds: refused });
    }
    const created = await db.insert(patientAssignment).values(followedIds.map((patientId) => ({
      patientId, internId: context.intern.id, etablissementId: context.doctor.etablissementId, assignedByDoctorId: context.doctor.id,
    }))).onConflictDoNothing().returning({ id: patientAssignment.id });
    const already = followedIds.length - created.length;
    const message = `${created.length} patient(s) affecté(s) à ${context.intern.name}${already ? `, ${already} l'étai(en)t déjà` : ""}.`;
    return res.status(201).json({ success: true, message, created: created.length, alreadyAssigned: already });
  } catch (error) {
    console.error("Erreur affectation groupée :", error);
    return res.status(500).json({ success: false, message: "Impossible d'affecter ces patients." });
  }
};

/** Retire plusieurs patients d'un stagiaire (fin d'affectation, historique conservé). */
export const unassignPatientsFromIntern = async (req: Request<{ internId: string }, {}, { patientIds: string[] }>, res: Response<unknown, Locals>) => {
  try {
    const context = await loadInternForDoctor(req.params.internId, res.locals.user!.id);
    if (!context) return res.status(404).json(internNotFound);
    const ended = await db.update(patientAssignment).set({ endedAt: new Date(), endedByUserId: res.locals.user!.id })
      .where(and(
        eq(patientAssignment.internId, context.intern.id),
        eq(patientAssignment.assignedByDoctorId, context.doctor.id),
        inArray(patientAssignment.patientId, [...new Set(req.body.patientIds)]),
        isNull(patientAssignment.endedAt),
      )).returning({ id: patientAssignment.id });
    return res.status(200).json({ success: true, message: `${ended.length} affectation(s) retirée(s).`, ended: ended.length });
  } catch (error) {
    console.error("Erreur retrait d'affectations :", error);
    return res.status(500).json({ success: false, message: "Impossible de retirer ces affectations." });
  }
};

