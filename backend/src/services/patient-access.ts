import { and, eq, isNull } from "drizzle-orm";
import { db } from "../db/index.js";
import { doctor, intern, patient, patientAssignment, psychologist } from "../db/schema.js";
import { decidePatientAccess, getRoles } from "./patient-access.policy.js";
import { recordAudit } from "./audit.js";
import type { AccessActor, AccessAs, PatientAccessDecision, PatientFacts } from "./patient-access.policy.js";

export * from "./patient-access.policy.js";

type Profile = { id: string; etablissementId: string; status: string };

const deny = (reason: "PATIENT_NOT_FOUND"): PatientAccessDecision => ({ allowed: false, reason });

export const loadDoctorProfile = async (userId: string): Promise<Profile | null> => {
  const [profile] = await db.select({ id: doctor.id, etablissementId: doctor.etablissementId, status: doctor.status })
    .from(doctor).where(eq(doctor.userId, userId)).limit(1);
  return profile ?? null;
};

export const loadInternProfile = async (userId: string): Promise<Profile | null> => {
  const [profile] = await db.select({ id: intern.id, etablissementId: intern.etablissementId, status: intern.status })
    .from(intern).where(eq(intern.userId, userId)).limit(1);
  return profile ?? null;
};

export const loadPsychologistProfile = async (userId: string): Promise<Profile | null> => {
  const [profile] = await db.select({ id: psychologist.id, etablissementId: psychologist.etablissementId, status: psychologist.status })
    .from(psychologist).where(eq(psychologist.userId, userId)).limit(1);
  return profile ?? null;
};

export const loadActor = async (user: { id: string; role?: string | null }): Promise<AccessActor> => {
  const roles = getRoles(user.role ?? "patient");
  return {
    userId: user.id,
    roles,
    doctor: roles.includes("medecin") ? await loadDoctorProfile(user.id) : null,
    intern: roles.includes("stagiaire") ? await loadInternProfile(user.id) : null,
    psychologist: roles.includes("psychologue") ? await loadPsychologistProfile(user.id) : null,
  };
};

export const loadPatientFacts = async (patientId: string): Promise<PatientFacts | null> => {
  const [profile] = await db.select({ id: patient.id, userId: patient.userId, etablissementId: patient.etablissementId, doctorId: patient.doctorId, psychologistId: patient.psychologistId })
    .from(patient).where(eq(patient.id, patientId)).limit(1);
  if (!profile) return null;
  const activeAssignments = await db.select({
    internId: patientAssignment.internId,
    assignedByDoctorId: patientAssignment.assignedByDoctorId,
    etablissementId: patientAssignment.etablissementId,
  }).from(patientAssignment).where(and(eq(patientAssignment.patientId, patientId), isNull(patientAssignment.endedAt)));
  return { ...profile, activeAssignments };
};

export const loadPatientAccess = async (
  user: { id: string; role?: string | null },
  patientId: string | string[] | undefined,
  allowedAs: readonly AccessAs[],
): Promise<PatientAccessDecision> => {
  if (typeof patientId !== "string" || !patientId) return deny("PATIENT_NOT_FOUND");
  const [actor, facts] = await Promise.all([loadActor(user), loadPatientFacts(patientId)]);
  const decision = decidePatientAccess(actor, facts, allowedAs);
  // Tout accès refusé à un patient est tracé (F32), avec le motif ; le patient n'est lié que s'il existe.
  if (!decision.allowed) {
    await recordAudit({
      actorUserId: user.id, actorRole: user.role ?? null, patientId: facts?.id ?? null,
      etablissementId: actor.doctor?.etablissementId ?? actor.intern?.etablissementId ?? actor.psychologist?.etablissementId ?? facts?.etablissementId ?? null,
      action: "PATIENT_ACCESS", entityType: "PATIENT", entityId: patientId, outcome: "DENIED", reason: decision.reason,
      metadata: { allowedAs },
    });
  }
  return decision;
};
