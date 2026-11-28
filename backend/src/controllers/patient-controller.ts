import type { Request, Response } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { and, count, eq, gt, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { db } from "../db/index.js";
import { account as authAccount, doctor, etablissement, hospitalAdmin, intern, patient, patientAssignment, patientInvitation, psychologist, user } from "../db/schema.js";
import { sendPatientInvitationEmail } from "../resend/email.js";
import { recordAudit } from "../services/audit.js";
import { appAccessStatus, isPlaceholderEmail, placeholderEmail } from "../services/patient-registration.rules.js";
import { auth } from "../lib/auth.js";
import type { AuthenticatedLocals } from "../middleware/authentication.js";
import { CONSENT_VERSION, consentState } from "../services/consent.rules.js";
import { applyConsentChoice, loadConsentRows } from "./privacy-controller.js";
import { ltfuSuggestionsFor } from "../services/care-status.js";
import type {
  CreatePatientInput,
  PatientFilterInput,
  PatientIdInput,
  RegisterPatientInput,
  UpdatePatientInput,
} from "../zod-schema/patients.js";

type PatientLocals = Partial<AuthenticatedLocals> & {
  validatedQuery?: PatientFilterInput | { search: string };
};
type PatientScope = { kind: "all" } | { kind: "hospital"; etablissementId: string } | { kind: "doctor"; etablissementId: string; doctorId: string } | { kind: "intern"; etablissementId: string; internId: string } | { kind: "psychologist"; etablissementId: string; psychologistId: string } | { kind: "none" };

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
  if (roles.includes("psychologue")) {
    const [profile] = await db.select({ etablissementId: psychologist.etablissementId, psychologistId: psychologist.id })
      .from(psychologist).where(and(eq(psychologist.userId, userId), eq(psychologist.status, "active"))).limit(1);
    return profile ? { kind: "psychologist", etablissementId: profile.etablissementId, psychologistId: profile.psychologistId } : { kind: "none" };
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
    // Le statut de suivi (« perdu de vue »…) est une information de l'équipe soignante : il figure dans l'export des données, pas dans l'application.
    const { careStatus: _careStatus, careStatusSince: _careStatusSince, ...profile } = data;
    return res.status(200).json({ success: true, patient: profile, consents, consentRequired: consents.careRequired, consentVersion: CONSENT_VERSION });
  } catch (error) {
    console.error("Erreur récupération du profil patient :", error);
    return res.status(500).json({ success: false, message: "Une erreur est survenue lors de la récupération du profil patient." });
  }
};

/**
 * Mon équipe de soins (application patient) : code MedTrack, établissement, médecin et psychologue reliés.
 * Uniquement des noms et coordonnées de l'établissement : ni téléphone personnel des soignants, ni statut de suivi.
 */
export const getMyCareTeam = async (_req: Request, res: Response<unknown, Partial<AuthenticatedLocals>>) => {
  try {
    const [profile] = await db.select({ id: patient.id, code: patient.code, fileNumber: patient.fileNumber, etablissementId: patient.etablissementId, doctorId: patient.doctorId, psychologistId: patient.psychologistId })
      .from(patient).where(eq(patient.userId, res.locals.user!.id)).limit(1);
    if (!profile) return res.status(404).json({ success: false, code: "PATIENT_PROFILE_MISSING", message: "Aucun profil patient n'est associé à ce compte." });
    const [hospital] = profile.etablissementId
      ? await db.select({ name: etablissement.name, city: etablissement.city, address: etablissement.address, phone: etablissement.phone }).from(etablissement).where(eq(etablissement.id, profile.etablissementId)).limit(1)
      : [];
    const [treating] = profile.doctorId
      ? await db.select({ name: user.name, specialty: doctor.specialty, department: doctor.department }).from(doctor).innerJoin(user, eq(doctor.userId, user.id)).where(eq(doctor.id, profile.doctorId)).limit(1)
      : [];
    const [psy] = profile.psychologistId
      ? await db.select({ name: user.name, title: psychologist.title }).from(psychologist).innerJoin(user, eq(psychologist.userId, user.id)).where(and(eq(psychologist.id, profile.psychologistId), eq(psychologist.status, "active"))).limit(1)
      : [];
    return res.status(200).json({ success: true, code: profile.code, fileNumber: profile.fileNumber, etablissement: hospital ?? null, doctor: treating ?? null, psychologist: psy ?? null });
  } catch (error) {
    console.error("Erreur lecture équipe de soins :", error);
    return res.status(500).json({ success: false, message: "Impossible de charger votre équipe de soins." });
  }
};

export const getPatients = async (
  _req: Request,
  res: Response<unknown, PatientLocals>,
) => {
  try {
    const scope = await getPatientScope(res.locals.user?.role, res.locals.user!.id);
    if (scope.kind === "none") return res.status(403).json({ success: false, message: "Aucun établissement n'est associé à ce compte." });
    const { page, limit, search, careStatus } = res.locals.validatedQuery as PatientFilterInput;
    const searchFilter = search
      ? or(
          ilike(user.name, `%${search}%`), ilike(user.email, `%${search}%`),
          ilike(patient.phone, `%${search}%`), ilike(patient.residence, `%${search}%`),
          ilike(patient.code, `%${search}%`), ilike(patient.fileNumber, `%${search}%`),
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
    // Psychologue : uniquement les patients qui lui sont reliés, dans son établissement (même règle que patient-access).
    const psychologistFilter = scope.kind === "psychologist" ? and(eq(patient.psychologistId, scope.psychologistId), eq(patient.etablissementId, scope.etablissementId)) : undefined;
    const scopeFilter = scope.kind === "hospital" ? eq(patient.etablissementId, scope.etablissementId) : scope.kind === "doctor" ? eq(patient.doctorId, scope.doctorId) : scope.kind === "psychologist" ? psychologistFilter : internFilter;
    const filters = and(scopeFilter, searchFilter, careStatus ? eq(patient.careStatus, careStatus) : undefined);
    const [total] = await db.select({ total: count() })
      .from(patient).innerJoin(user, eq(patient.userId, user.id)).where(filters);
    const rows = await db.select({
      patient,
      user: { id: user.id, name: user.name, email: user.email, banned: user.banned, banReason: user.banReason },
      // Moyen de connexion existant (mot de passe choisi ou compte Google) : l'accès à l'application est actif.
      hasSignIn: sql<boolean>`EXISTS (SELECT 1 FROM ${authAccount} WHERE ${authAccount.userId} = ${user.id})`,
    })
      .from(patient).innerJoin(user, eq(patient.userId, user.id)).where(filters)
      .limit(limit).offset((page - 1) * limit).orderBy(user.name);
    const totalItems = Number(total?.total ?? 0);
    // Suggestion « perdu de vue » pour l'équipe soignante (jamais appliquée automatiquement).
    const suggestions = scope.kind === "hospital" ? new Map() : await ltfuSuggestionsFor(rows.map((row) => ({ id: row.patient.id, careStatus: row.patient.careStatus })));
    return res.status(200).json({
      success: true,
      patients: rows.map(({ patient: profile, user: account, hasSignIn }) => ({
        ...profile, ltfuSuggestion: suggestions.get(profile.id) ?? null, user: { ...account, email: isPlaceholderEmail(account.email) ? null : account.email },
        banned: account.banned, banReason: account.banReason, appAccess: appAccessStatus(account.email, Boolean(hasSignIn)),
      })),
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
    if (existing.careStatus === "DECEASED") return res.status(409).json({ success: false, message: "Ce patient est déclaré décédé : son accès ne peut pas être réactivé. Si c'est une erreur, le médecin traitant corrige le statut." });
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

/* ---------- Enregistrement d'un patient par son médecin (P2.2) ---------- */

const activeDoctorOf = async (userId: string) => {
  const [profile] = await db.select({ id: doctor.id, etablissementId: doctor.etablissementId, name: user.name, etablissementName: etablissement.name })
    .from(doctor).innerJoin(user, eq(doctor.userId, user.id)).innerJoin(etablissement, eq(doctor.etablissementId, etablissement.id))
    .where(and(eq(doctor.userId, userId), eq(doctor.status, "active"))).limit(1);
  return profile ?? null;
};

const invitePatient = async (to: string, name: string, doctorProfile: { name: string; etablissementName: string }) => {
  try {
    await sendPatientInvitationEmail({ to, name, doctorName: doctorProfile.name, etablissementName: doctorProfile.etablissementName });
    return true;
  } catch (error) {
    console.error("Erreur envoi invitation patient :", error);
    return false;
  }
};

/**
 * Le médecin enregistre un patient (sans smartphone, ou pour l'aider à démarrer). Le patient est aussitôt suivi par ce médecin.
 * Avec e-mail : compte sans mot de passe + invitation. Sans e-mail : adresse technique, aucune connexion possible.
 * Une adresse déjà connue n'est jamais reprise : le patient s'associe alors lui-même avec un code du médecin.
 */
export const registerPatient = async (req: Request<{}, {}, RegisterPatientInput>, res: Response<unknown, Partial<AuthenticatedLocals>>) => {
  let createdUserId: string | null = null;
  try {
    const doctorProfile = await activeDoctorOf(res.locals.user!.id);
    if (!doctorProfile) return res.status(403).json({ success: false, message: "Un profil médecin actif est requis." });
    const { name, email, consents, ...profile } = req.body;
    if (email) {
      const [existing] = await db.select({ id: user.id }).from(user).where(eq(user.email, email)).limit(1);
      if (existing) return res.status(409).json({ success: false, code: "EMAIL_IN_USE", message: "Un compte existe déjà avec cette adresse. Donnez au patient un code d’association (« Inviter un patient ») pour qu’il rejoigne votre suivi depuis son compte." });
    }
    // Appel serveur sans en-têtes : Better Auth crée le compte sans mot de passe.
    const created = await auth.api.createUser({ body: { email: email ?? placeholderEmail(randomUUID()), name, role: "patient" } });
    createdUserId = created.user.id;
    const [registered] = await db.insert(patient).values({ ...profile, userId: createdUserId, etablissementId: doctorProfile.etablissementId, doctorId: doctorProfile.id }).returning();
    if (!registered) throw new Error("La création du profil patient n'a retourné aucune ligne.");
    // Consentement recueilli par le médecin (tracé avec le médecin comme auteur).
    await applyConsentChoice(registered, res.locals.user!, consents);
    await recordAudit({ actorUserId: res.locals.user!.id, actorRole: res.locals.user!.role ?? null, patientId: registered.id, etablissementId: doctorProfile.etablissementId, action: "CREATE", entityType: "PATIENT", entityId: registered.id, metadata: { registeredByDoctor: true, withEmail: Boolean(email) } });
    const invitationSent = email ? await invitePatient(email, name, doctorProfile) : false;
    const message = !email ? "Patient enregistré, sans accès à l’application (aucun e-mail)."
      : invitationSent ? `Patient enregistré. Une invitation a été envoyée à ${email}.` : "Patient enregistré, mais l’invitation n’a pas pu être envoyée : utilisez « Renvoyer l’invitation ».";
    return res.status(201).json({ success: true, message, patient: registered, invitationSent });
  } catch (error) {
    // Pas de compte orphelin si le profil n'a pas pu être créé.
    if (createdUserId) {
      const [orphan] = await db.select({ id: patient.id }).from(patient).where(eq(patient.userId, createdUserId)).limit(1).catch(() => [undefined]);
      if (!orphan) await db.delete(user).where(eq(user.id, createdUserId)).catch(() => undefined);
    }
    console.error("Erreur enregistrement patient par le médecin :", error);
    return res.status(500).json({ success: false, message: "Une erreur est survenue lors de l’enregistrement du patient." });
  }
};

/**
 * Accès à l'application d'un patient suivi : ajoute l'e-mail d'un patient qui n'en avait pas, puis (r)envoie l'invitation.
 * Refusé si le patient a déjà un moyen de connexion : il utilise alors « Mot de passe oublié ».
 */
export const sendPatientAccess = async (req: Request<PatientIdInput, {}, { email?: string }>, res: Response<unknown, Partial<AuthenticatedLocals>>) => {
  try {
    const doctorProfile = await activeDoctorOf(res.locals.user!.id);
    if (!doctorProfile) return res.status(403).json({ success: false, message: "Un profil médecin actif est requis." });
    const [target] = await db.select({ userId: patient.userId, anonymizedAt: patient.anonymizedAt, email: user.email, name: user.name })
      .from(patient).innerJoin(user, eq(patient.userId, user.id))
      .where(and(eq(patient.id, req.params.id), eq(patient.doctorId, doctorProfile.id), eq(patient.etablissementId, doctorProfile.etablissementId))).limit(1);
    if (!target) return res.status(404).json({ success: false, message: "Patient introuvable ou non suivi par vous." });
    if (target.anonymizedAt) return res.status(409).json({ success: false, message: "Ce patient a supprimé son compte." });
    const [signIn] = await db.select({ id: authAccount.id }).from(authAccount).where(eq(authAccount.userId, target.userId)).limit(1);
    if (signIn) return res.status(409).json({ success: false, code: "ACCESS_ALREADY_ACTIVE", message: "Ce patient a déjà activé son accès. En cas d’oubli, il utilise « Mot de passe oublié »." });

    let email = target.email;
    if (isPlaceholderEmail(email)) {
      if (!req.body.email) return res.status(400).json({ success: false, message: "Saisissez l’adresse e-mail du patient." });
      const [taken] = await db.select({ id: user.id }).from(user).where(eq(user.email, req.body.email)).limit(1);
      if (taken) return res.status(409).json({ success: false, code: "EMAIL_IN_USE", message: "Cette adresse est déjà utilisée par un autre compte." });
      await db.update(user).set({ email: req.body.email, emailVerified: false }).where(eq(user.id, target.userId));
      email = req.body.email;
    } else if (req.body.email && req.body.email !== email) {
      return res.status(409).json({ success: false, message: "Ce patient a déjà une adresse e-mail ; elle ne peut pas être remplacée ici." });
    }
    const sent = await invitePatient(email, target.name, doctorProfile);
    if (!sent) return res.status(502).json({ success: false, message: "L’e-mail d’invitation n’a pas pu être envoyé. Vérifiez la configuration de l’envoi d’e-mails." });
    return res.status(200).json({ success: true, message: `Invitation envoyée à ${email}.` });
  } catch (error) {
    console.error("Erreur envoi accès patient :", error);
    return res.status(500).json({ success: false, message: "Impossible d’envoyer l’invitation." });
  }
};
