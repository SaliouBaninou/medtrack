import type { Request, Response } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { and, count, eq, gt, ilike, inArray, isNull, or } from "drizzle-orm";
import { createHash, randomBytes } from "node:crypto";
import { db } from "../db/index.js";
import { doctor, hospitalAdmin, intern, patient, patientAssignment, patientInvitation, user } from "../db/schema.js";
import { auth } from "../lib/auth.js";
import type { AuthenticatedLocals } from "../middleware/authentication.js";
import { CONSENT_VERSION, consentState } from "../services/consent.rules.js";
import { applyConsentChoice, loadConsentRows } from "./privacy-controller.js";
import type {
  CreatePatientInput,
  PatientFilterInput,
  PatientIdInput,
  UpdatePatientInput,
} from "../zod-schema/patients.js";

type PatientLocals = Partial<AuthenticatedLocals> & {
  validatedQuery?: PatientFilterInput | { search: string };
};
type PatientScope = { kind: "all" } | { kind: "hospital"; etablissementId: string } | { kind: "doctor"; etablissementId: string; doctorId: string } | { kind: "intern"; etablissementId: string; internId: string } | { kind: "none" };

const isForeignKeyViolation = (error: unknown): boolean => {
  const candidate = error as { code?: unknown; cause?: unknown } | null;
  return candidate?.code === "23503" || (candidate?.cause ? isForeignKeyViolation(candidate.cause) : false);
};

const rolesFor = (role: string | null | undefined) => String(role ?? "patient").split(",").map((value) => value.trim());

const getPatientScope = async (role: string | null | undefined, userId: string): Promise<PatientScope> => {
  const roles = rolesFor(role);
  if (roles.includes("superadmin")) return { kind: "all" };
  if (roles.includes("admin")) {
    const [profile] = await db.select({ etablissementId: hospitalAdmin.etablissementId })
      .from(hospitalAdmin).where(eq(hospitalAdmin.userId, userId)).limit(1);
    return profile ? { kind: "hospital", etablissementId: profile.etablissementId } : { kind: "none" };
  }
  if (roles.includes("medecin")) {
    const [profile] = await db.select({ etablissementId: doctor.etablissementId, doctorId: doctor.id })
      .from(doctor).where(eq(doctor.userId, userId)).limit(1);
    return profile ? { kind: "doctor", etablissementId: profile.etablissementId, doctorId: profile.doctorId } : { kind: "none" };
  }
  if (roles.includes("stagiaire")) {
    const [profile] = await db.select({ etablissementId: intern.etablissementId, internId: intern.id })
      .from(intern).where(and(eq(intern.userId, userId), eq(intern.status, "active"))).limit(1);
    return profile ? { kind: "intern", etablissementId: profile.etablissementId, internId: profile.internId } : { kind: "none" };
  }
  return { kind: "none" };
};

const hasPatientScope = (scope: PatientScope, etablissementId: string | null, doctorId: string | null) =>
  scope.kind === "all" || (scope.kind === "hospital" && scope.etablissementId === etablissementId) || (scope.kind === "doctor" && scope.doctorId === doctorId);

export const createPatient = async (
  req: Request<{}, {}, CreatePatientInput>,
  res: Response<unknown, Partial<AuthenticatedLocals>>,
) => {
  try {
    const { invitationCode, consents, ...profile } = req.body;
    const userId = res.locals.user!.id;
    // Un compte n'a qu'un profil patient : un second envoi (double appui, écran affiché à tort) ne doit ni échouer en 500 ni consommer de code.
    const existing = await db.query.patient.findFirst({ where: { userId } });
    if (existing) return res.status(409).json({ success: false, code: "PATIENT_PROFILE_EXISTS", message: "Votre profil patient est déjà créé.", patient: existing });
    let invitation: typeof patientInvitation.$inferSelect | undefined;
    let claimedNow = false;
    if (invitationCode) {
      const codeHash = createHash("sha256").update(invitationCode.toUpperCase()).digest("hex");
      const [claimed] = await db.update(patientInvitation)
        .set({ usedAt: new Date(), acceptedByUserId: res.locals.user!.id })
        .where(and(eq(patientInvitation.codeHash, codeHash), isNull(patientInvitation.usedAt), gt(patientInvitation.expiresAt, new Date())))
        .returning();
      invitation = claimed;
      claimedNow = Boolean(claimed);
      if (!invitation) {
        return res.status(400).json({ success: false, message: "Code d’association invalide ou expiré." });
      }
    }
    if (!invitation) invitation = await db.query.patientInvitation.findFirst({ where: { acceptedByUserId: res.locals.user!.id } });
    // Si le profil n'est pas créé, le code d'invitation consommé par cette requête est rendu au patient.
    const releaseInvitation = async () => {
      if (!claimedNow || !invitation) return;
      await db.update(patientInvitation).set({ usedAt: null, acceptedByUserId: null })
        .where(and(eq(patientInvitation.id, invitation.id), eq(patientInvitation.acceptedByUserId, userId)));
    };
    let created: typeof patient.$inferSelect | undefined;
    try {
      [created] = await db.insert(patient).values({
        ...profile, userId,
        ...(invitation ? { etablissementId: invitation.etablissementId, doctorId: invitation.doctorId } : {}),
      }).onConflictDoNothing({ target: patient.userId }).returning();
    } catch (error) {
      await releaseInvitation().catch(() => undefined);
      throw error;
    }
    if (!created) {
      // Profil créé entre-temps par un autre envoi.
      await releaseInvitation();
      const current = await db.query.patient.findFirst({ where: { userId } });
      return res.status(409).json({ success: false, code: "PATIENT_PROFILE_EXISTS", message: "Votre profil patient est déjà créé.", patient: current });
    }
    // Le profil existe : un accord non enregistré (texte changé entre-temps) sera redemandé par l'application.
    if (consents) {
      await applyConsentChoice(created, res.locals.user!, consents).catch((error) => console.error("Consentement initial non enregistré :", error));
    }
    const consentStatus = consentState(await loadConsentRows(created.id));
    return res.status(201).json({ success: true, message: "Profil patient créé avec succès", patient: created, consents: consentStatus, consentRequired: consentStatus.careRequired });
  } catch (error) {
    console.error("Erreur création patient :", error);
    return res.status(500).json({ success: false, message: "Une erreur est survenue lors de la création du profil patient." });
  }
};

export const createPatientInvitation = async (
  _req: Request,
  res: Response<unknown, Partial<AuthenticatedLocals>>,
) => {
  try {
    const [profile] = await db.select({ id: doctor.id, etablissementId: doctor.etablissementId })
      .from(doctor).where(and(eq(doctor.userId, res.locals.user!.id), eq(doctor.status, "active"))).limit(1);
    if (!profile) return res.status(403).json({ success: false, message: "Un profil médecin actif est requis." });
    const code = randomBytes(6).toString("hex").toUpperCase();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await db.insert(patientInvitation).values({
      codeHash: createHash("sha256").update(code).digest("hex"), doctorId: profile.id,
      etablissementId: profile.etablissementId, expiresAt,
    });
    return res.status(201).json({ success: true, code, expiresAt, message: "Code valable 7 jours et utilisable une seule fois." });
  } catch (error) {
    console.error("Erreur création code patient :", error);
    return res.status(500).json({ success: false, message: "Impossible de créer le code d’association." });
  }
};

export const acceptPatientInvitation = async (
  req: Request<{}, {}, { code: string }>,
  res: Response<unknown, Partial<AuthenticatedLocals>>,
) => {
  try {
    const userId = res.locals.user!.id;
    const codeHash = createHash("sha256").update(req.body.code.toUpperCase()).digest("hex");
    const patientProfile = await db.query.patient.findFirst({ where: { userId } });
    if (!patientProfile) {
      return res.status(404).json({ success: false, message: "Complétez d’abord votre profil patient avant de saisir le code du médecin." });
    }

    let invitation = await db.query.patientInvitation.findFirst({
      where: { codeHash, acceptedByUserId: userId },
    });
    if (!invitation) {
      const [claimed] = await db.update(patientInvitation)
        .set({ usedAt: new Date(), acceptedByUserId: userId })
        .where(and(eq(patientInvitation.codeHash, codeHash), isNull(patientInvitation.usedAt), gt(patientInvitation.expiresAt, new Date())))
        .returning();
      invitation = claimed;
    }
    if (!invitation) {
      return res.status(400).json({ success: false, message: "Code invalide, expiré ou déjà utilisé." });
    }

    const [updatedPatient] = await db.update(patient)
      .set({ doctorId: invitation.doctorId, etablissementId: invitation.etablissementId, updated_at: new Date() })
      .where(eq(patient.userId, userId))
      .returning({ id: patient.id });
    if (!updatedPatient) {
      return res.status(404).json({ success: false, message: "Profil patient introuvable. Actualisez et réessayez." });
    }
    return res.status(200).json({ success: true, message: "Compte associé au médecin et à son hôpital." });
  } catch (error) {
    console.error("Erreur validation code patient :", error);
    return res.status(500).json({ success: false, message: "Impossible de valider le code d’association." });
  }
};

export const getMyPatient = async (
  _req: Request,
  res: Response<unknown, Partial<AuthenticatedLocals>>,
) => {
  try {
    const data = await db.query.patient.findFirst({ where: { userId: res.locals.user!.id } });
    if (!data) return res.status(404).json({ success: false, code: "PATIENT_PROFILE_MISSING", message: "Aucun profil patient n'est associé à ce compte." });
    const consents = consentState(await loadConsentRows(data.id));
    return res.status(200).json({ success: true, patient: data, consents, consentRequired: consents.careRequired, consentVersion: CONSENT_VERSION });
  } catch (error) {
    console.error("Erreur récupération du profil patient :", error);
    return res.status(500).json({ success: false, message: "Une erreur est survenue lors de la récupération du profil patient." });
  }
};

export const getPatients = async (
  _req: Request,
  res: Response<unknown, PatientLocals>,
) => {
  try {
    const scope = await getPatientScope(res.locals.user?.role, res.locals.user!.id);
    if (scope.kind === "none") return res.status(403).json({ success: false, message: "Aucun établissement n'est associé à ce compte." });
    const { page, limit, search } = res.locals.validatedQuery as PatientFilterInput;
    const searchFilter = search
      ? or(
          ilike(user.name, `%${search}%`), ilike(user.email, `%${search}%`),
          ilike(patient.phone, `%${search}%`), ilike(patient.residence, `%${search}%`),
        )
      : undefined;
    // Stagiaire : uniquement les patients affectés en cours, par le médecin qui les suit encore (même règle que patient-access).
    const internFilter = scope.kind === "intern"
      ? and(eq(patient.etablissementId, scope.etablissementId), inArray(patient.id, db.select({ id: patientAssignment.patientId }).from(patientAssignment).where(and(
          eq(patientAssignment.internId, scope.internId),
          eq(patientAssignment.etablissementId, scope.etablissementId),
          isNull(patientAssignment.endedAt),
          eq(patientAssignment.assignedByDoctorId, patient.doctorId),
        ))))
      : undefined;
    const scopeFilter = scope.kind === "hospital" ? eq(patient.etablissementId, scope.etablissementId) : scope.kind === "doctor" ? eq(patient.doctorId, scope.doctorId) : internFilter;
    const filters = and(scopeFilter, searchFilter);
    const [total] = await db.select({ total: count() })
      .from(patient).innerJoin(user, eq(patient.userId, user.id)).where(filters);
    const rows = await db.select({
      patient,
      user: { id: user.id, name: user.name, email: user.email, banned: user.banned, banReason: user.banReason },
    })
      .from(patient).innerJoin(user, eq(patient.userId, user.id)).where(filters)
      .limit(limit).offset((page - 1) * limit).orderBy(user.name);
    const totalItems = Number(total?.total ?? 0);
    return res.status(200).json({
      success: true,
      patients: rows.map(({ patient: profile, user: account }) => ({ ...profile, user: account, banned: account.banned, banReason: account.banReason })),
      pagination: { currentPage: page, perPage: limit, totalItems, totalPages: Math.ceil(totalItems / limit) },
    });
  } catch (error) {
    console.error("Erreur récupération des patients :", error);
    return res.status(500).json({ success: false, message: "Une erreur est survenue lors de la récupération des patients." });
  }
};

export const getUnassignedPatients = async (
  _req: Request,
  res: Response<unknown, PatientLocals>,
) => {
  try {
    const scope = await getPatientScope(res.locals.user?.role, res.locals.user!.id);
    if (!rolesFor(res.locals.user?.role).includes("admin") || scope.kind !== "hospital") {
      return res.status(403).json({ success: false, message: "Cette recherche est réservée à l'administrateur d'un établissement." });
    }
    const { search } = res.locals.validatedQuery as { search: string };
    const rows = await db.select({
      id: patient.id,
      userId: patient.userId,
      name: user.name,
      email: user.email,
    })
      .from(patient).innerJoin(user, eq(patient.userId, user.id))
      .where(and(isNull(patient.etablissementId), or(ilike(user.email, `%${search}%`), ilike(user.name, `%${search}%`))))
      .orderBy(user.name).limit(10);
    return res.status(200).json({ success: true, patients: rows });
  } catch (error) {
    console.error("Erreur recherche patients non associés :", error);
    return res.status(500).json({ success: false, message: "Une erreur est survenue lors de la recherche des patients." });
  }
};

export const assignPatientToHospital = async (
  req: Request<PatientIdInput>,
  res: Response<unknown, Partial<AuthenticatedLocals>>,
) => {
  try {
    const scope = await getPatientScope(res.locals.user?.role, res.locals.user!.id);
    if (scope.kind !== "hospital" || !rolesFor(res.locals.user?.role).includes("admin")) {
      return res.status(403).json({ success: false, message: "Seul un administrateur d'établissement peut associer un patient." });
    }
    const [assigned] = await db.update(patient)
      .set({ etablissementId: scope.etablissementId, updated_at: new Date() })
      .where(and(eq(patient.id, req.params.id), isNull(patient.etablissementId)))
      .returning({ id: patient.id, etablissementId: patient.etablissementId });
    if (assigned) return res.status(200).json({ success: true, message: "Patient associé à votre établissement." });
    const existing = await db.query.patient.findFirst({ where: { id: req.params.id } });
    return res.status(existing ? 409 : 404).json({
      success: false,
      message: existing ? "Ce patient est déjà associé à un établissement." : "Le patient n'existe pas.",
    });
  } catch (error) {
    console.error("Erreur association patient :", error);
    return res.status(500).json({ success: false, message: "Une erreur est survenue lors de l'association du patient." });
  }
};

const findPatient = (id: string) => db.query.patient.findFirst({ where: { id } });

/** Suspendre ou réactiver un compte patient : superadmin, ou administrateur de l'établissement auquel le patient est rattaché. */
const canSuspendPatient = async (role: string | null | undefined, requesterId: string, patientData: { userId: string; etablissementId: string | null }) => {
  if (requesterId === patientData.userId) return false;
  const scope = await getPatientScope(role, requesterId);
  return scope.kind === "all" || (scope.kind === "hospital" && patientData.etablissementId !== null && scope.etablissementId === patientData.etablissementId);
};

const canManagePatient = async (role: string | null | undefined, requesterId: string, patientData: { userId: string; etablissementId: string | null; doctorId: string | null }) => {
  if (requesterId === patientData.userId) return true;
  const scope = await getPatientScope(role, requesterId);
  return scope.kind === "all" || (scope.kind === "doctor" && hasPatientScope(scope, patientData.etablissementId, patientData.doctorId));
};

export const getPatient = async (
  req: Request<PatientIdInput>,
  res: Response<unknown, Partial<AuthenticatedLocals>>,
) => {
  try {
    const data = await findPatient(req.params.id);
    if (!data) return res.status(404).json({ success: false, message: "Le patient n'existe pas." });
    if (!(await canManagePatient(res.locals.user?.role, res.locals.user!.id, data))) {
      return res.status(403).json({ success: false, message: "Ce patient n'est pas associé à votre établissement." });
    }
    return res.status(200).json({ success: true, patient: data });
  } catch (error) {
    console.error("Erreur récupération patient :", error);
    return res.status(500).json({ success: false, message: "Une erreur est survenue lors de la récupération du patient." });
  }
};

export const updatePatient = async (
  req: Request<PatientIdInput, {}, UpdatePatientInput>,
  res: Response<unknown, Partial<AuthenticatedLocals>>,
) => {
  try {
    const existing = await findPatient(req.params.id);
    if (!existing) return res.status(404).json({ success: false, message: "Le patient n'existe pas." });
    if (!(await canManagePatient(res.locals.user?.role, res.locals.user!.id, existing))) {
      return res.status(403).json({ success: false, message: "Ce patient n'est pas associé à votre établissement." });
    }
    const [updated] = await db.update(patient).set({ ...req.body, updated_at: new Date() })
      .where(eq(patient.id, req.params.id)).returning();
    return res.status(200).json({ success: true, message: "Profil patient mis à jour avec succès", patient: updated });
  } catch (error) {
    console.error("Erreur mise à jour patient :", error);
    return res.status(500).json({ success: false, message: "Une erreur est survenue lors de la mise à jour du patient." });
  }
};

export const banPatient = async (
  req: Request<PatientIdInput>,
  res: Response<unknown, Partial<AuthenticatedLocals>>,
) => {
  try {
    const existing = await findPatient(req.params.id);
    if (!existing) return res.status(404).json({ success: false, message: "Le patient n'existe pas." });
    if (!(await canSuspendPatient(res.locals.user?.role, res.locals.user!.id, existing))) {
      return res.status(403).json({ success: false, message: "Ce patient n'est pas rattaché à votre établissement." });
    }
    await auth.api.banUser({
      body: { userId: existing.userId, banReason: "Compte patient suspendu par l'administrateur de son établissement." },
      headers: fromNodeHeaders(req.headers),
    });
    return res.status(200).json({ success: true, message: "Compte patient suspendu." });
  } catch (error) {
    console.error("Erreur bannissement patient :", error);
    return res.status(500).json({ success: false, message: "Une erreur est survenue lors du bannissement du patient." });
  }
};

export const unbanPatient = async (
  req: Request<PatientIdInput>,
  res: Response<unknown, Partial<AuthenticatedLocals>>,
) => {
  try {
    const existing = await findPatient(req.params.id);
    if (!existing) return res.status(404).json({ success: false, message: "Le patient n'existe pas." });
    if (!(await canSuspendPatient(res.locals.user?.role, res.locals.user!.id, existing))) {
      return res.status(403).json({ success: false, message: "Ce patient n'est pas rattaché à votre établissement." });
    }
    await auth.api.unbanUser({ body: { userId: existing.userId }, headers: fromNodeHeaders(req.headers) });
    return res.status(200).json({ success: true, message: "Patient réactivé avec succès." });
  } catch (error) {
    console.error("Erreur réactivation patient :", error);
    return res.status(500).json({ success: false, message: "Une erreur est survenue lors de la réactivation du patient." });
  }
};

export const deletePatient = async (
  req: Request<PatientIdInput>,
  res: Response<unknown, Partial<AuthenticatedLocals>>,
) => {
  try {
    const existing = await findPatient(req.params.id);
    if (!existing) return res.status(404).json({ success: false, message: "Le patient n'existe pas." });
    if (!(await canManagePatient(res.locals.user?.role, res.locals.user!.id, existing))) {
      return res.status(403).json({ success: false, message: "Ce patient n'est pas associé à votre établissement." });
    }
    let deleted: { id: string } | undefined;
    try {
      [deleted] = await db.delete(patient).where(eq(patient.id, req.params.id)).returning({ id: patient.id });
    } catch (error) {
      // Les données de santé et leur historique (prises, ordonnances, journal d'audit, consentements) ne sont jamais supprimés physiquement.
      if (isForeignKeyViolation(error)) return res.status(409).json({ success: false, code: "PATIENT_HAS_HISTORY", message: "Ce patient a un historique médical : son profil ne peut pas être supprimé." });
      throw error;
    }
    if (!deleted) return res.status(404).json({ success: false, message: "Le patient n'existe plus." });
    return res.status(200).json({ success: true, message: "Profil patient supprimé. Le compte utilisateur est conservé." });
  } catch (error) {
    console.error("Erreur suppression patient :", error);
    return res.status(500).json({ success: false, message: "Une erreur est survenue lors de la suppression du patient." });
  }
};
