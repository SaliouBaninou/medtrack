/**
 * Règle d'accès à un patient (cahier des charges F05, F33) :
 * utilisateur → établissement → rôle → affectation → patient.
 *
 * Fonction pure, sans accès à la base : c'est elle qui porte la règle et qui est testée
 * (patient-access.policy.test.ts). `patient-access.ts` rassemble les faits en base puis lui délègue la décision.
 */

export const getRoles = (role: string | null | undefined) =>
  String(role ?? "").split(",").map((value) => value.trim()).filter(Boolean);

type Profile = { id: string; etablissementId: string; status: string };

export type AccessActor = {
  userId: string;
  roles: string[];
  doctor: Profile | null;
  intern: Profile | null;
  psychologist: Profile | null;
};

export type PatientFacts = {
  id: string;
  userId: string;
  etablissementId: string | null;
  doctorId: string | null;
  /** Psychologue relié au patient par son médecin traitant (P2.3). */
  psychologistId: string | null;
  activeAssignments: { internId: string; assignedByDoctorId: string; etablissementId: string }[];
};

export type AccessDenialReason =
  | "PATIENT_NOT_FOUND"
  | "ROLE_NOT_ALLOWED"
  | "NOT_OWNER"
  | "NO_PROFILE"
  | "INACTIVE_PROFILE"
  | "OTHER_ETABLISSEMENT"
  | "NOT_FOLLOWING_DOCTOR"
  | "NOT_ASSIGNED"
  | "NOT_LINKED";

export type GrantedAccess =
  /** Le patient lui-même : tout son dossier, sans filtre d'établissement. */
  | { allowed: true; as: "patient"; patientId: string; etablissementId: string | null; etablissementFilter: null }
  /** Le médecin qui suit le patient, dans son établissement : lecture et écriture. */
  | { allowed: true; as: "doctor"; patientId: string; doctorId: string; etablissementId: string; etablissementFilter: string }
  /** Le stagiaire affecté par ce médecin, dans le même établissement : lecture seule. */
  | { allowed: true; as: "intern"; patientId: string; internId: string; etablissementId: string; etablissementFilter: string }
  /** Le psychologue relié au patient, dans le même établissement : dossier en lecture seule, suivi psychologique en écriture. */
  | { allowed: true; as: "psychologist"; patientId: string; psychologistId: string; etablissementId: string; etablissementFilter: string };

export type PatientAccessDecision = GrantedAccess | { allowed: false; reason: AccessDenialReason };

export type AccessAs = GrantedAccess["as"];

const deny = (reason: AccessDenialReason): PatientAccessDecision => ({ allowed: false, reason });

export const decidePatientAccess = (
  actor: AccessActor,
  facts: PatientFacts | null,
  allowedAs: readonly AccessAs[],
): PatientAccessDecision => {
  if (!facts) return deny("PATIENT_NOT_FOUND");

  if (actor.roles.includes("patient")) {
    if (!allowedAs.includes("patient")) return deny("ROLE_NOT_ALLOWED");
    if (facts.userId !== actor.userId) return deny("NOT_OWNER");
    return { allowed: true, as: "patient", patientId: facts.id, etablissementId: facts.etablissementId, etablissementFilter: null };
  }

  if (actor.roles.includes("medecin")) {
    if (!allowedAs.includes("doctor")) return deny("ROLE_NOT_ALLOWED");
    const profile = actor.doctor;
    if (!profile) return deny("NO_PROFILE");
    if (profile.status !== "active") return deny("INACTIVE_PROFILE");
    if (facts.etablissementId !== profile.etablissementId) return deny("OTHER_ETABLISSEMENT");
    if (facts.doctorId !== profile.id) return deny("NOT_FOLLOWING_DOCTOR");
    return { allowed: true, as: "doctor", patientId: facts.id, doctorId: profile.id, etablissementId: profile.etablissementId, etablissementFilter: profile.etablissementId };
  }

  if (actor.roles.includes("stagiaire")) {
    if (!allowedAs.includes("intern")) return deny("ROLE_NOT_ALLOWED");
    const profile = actor.intern;
    if (!profile) return deny("NO_PROFILE");
    if (profile.status !== "active") return deny("INACTIVE_PROFILE");
    if (facts.etablissementId !== profile.etablissementId) return deny("OTHER_ETABLISSEMENT");
    // L'affectation n'est valable que si elle vient du médecin qui suit encore le patient, dans le même établissement.
    const assigned = facts.activeAssignments.some((assignment) =>
      assignment.internId === profile.id &&
      assignment.etablissementId === profile.etablissementId &&
      assignment.assignedByDoctorId === facts.doctorId);
    if (!assigned) return deny("NOT_ASSIGNED");
    return { allowed: true, as: "intern", patientId: facts.id, internId: profile.id, etablissementId: profile.etablissementId, etablissementFilter: profile.etablissementId };
  }

  if (actor.roles.includes("psychologue")) {
    if (!allowedAs.includes("psychologist")) return deny("ROLE_NOT_ALLOWED");
    const profile = actor.psychologist;
    if (!profile) return deny("NO_PROFILE");
    if (profile.status !== "active") return deny("INACTIVE_PROFILE");
    if (facts.etablissementId !== profile.etablissementId) return deny("OTHER_ETABLISSEMENT");
    if (facts.psychologistId !== profile.id) return deny("NOT_LINKED");
    return { allowed: true, as: "psychologist", patientId: facts.id, psychologistId: profile.id, etablissementId: profile.etablissementId, etablissementFilter: profile.etablissementId };
  }

  // Admin et superadmin n'ont pas accès au contenu médical (v1.1, à confirmer par l'équipe médicale).
  return deny("ROLE_NOT_ALLOWED");
};
