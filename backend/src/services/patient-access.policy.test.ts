import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { decidePatientAccess, type AccessActor, type PatientFacts } from "./patient-access.policy.js";

// Jeu de données : deux hôpitaux A et B, un médecin et un stagiaire dans chacun.
const HOSPITAL_A = "etab-A";
const HOSPITAL_B = "etab-B";

const doctorA: AccessActor = { userId: "u-doc-a", roles: ["medecin"], doctor: { id: "doc-a", etablissementId: HOSPITAL_A, status: "active" }, intern: null, psychologist: null };
const otherDoctorA: AccessActor = { userId: "u-doc-a2", roles: ["medecin"], doctor: { id: "doc-a2", etablissementId: HOSPITAL_A, status: "active" }, intern: null, psychologist: null };
const doctorB: AccessActor = { userId: "u-doc-b", roles: ["medecin"], doctor: { id: "doc-b", etablissementId: HOSPITAL_B, status: "active" }, intern: null, psychologist: null };
const internA: AccessActor = { userId: "u-int-a", roles: ["stagiaire"], doctor: null, intern: { id: "int-a", etablissementId: HOSPITAL_A, status: "active" }, psychologist: null };
const internB: AccessActor = { userId: "u-int-b", roles: ["stagiaire"], doctor: null, intern: { id: "int-b", etablissementId: HOSPITAL_B, status: "active" }, psychologist: null };
const patientUser: AccessActor = { userId: "u-pat", roles: ["patient"], doctor: null, intern: null, psychologist: null };
const admin: AccessActor = { userId: "u-admin", roles: ["admin"], doctor: null, intern: null, psychologist: null };

const patientOfDoctorA = (overrides: Partial<PatientFacts> = {}): PatientFacts => ({
  id: "pat-1",
  userId: "u-pat",
  etablissementId: HOSPITAL_A,
  doctorId: "doc-a",
  psychologistId: null,
  activeAssignments: [],
  ...overrides,
});
const assignedToInternA = { internId: "int-a", assignedByDoctorId: "doc-a", etablissementId: HOSPITAL_A };

const psyA: AccessActor = { userId: "u-psy-a", roles: ["psychologue"], doctor: null, intern: null, psychologist: { id: "psy-a", etablissementId: HOSPITAL_A, status: "active" } };

const ALL = ["patient", "doctor", "intern", "psychologist"] as const;

describe("médecin", () => {
  it("accède au patient qu'il suit dans son établissement, avec le filtre de son établissement", () => {
    const decision = decidePatientAccess(doctorA, patientOfDoctorA(), ALL);
    assert.deepEqual(decision, { allowed: true, as: "doctor", patientId: "pat-1", doctorId: "doc-a", etablissementId: HOSPITAL_A, etablissementFilter: HOSPITAL_A });
  });

  it("est refusé pour un patient d'un autre établissement", () => {
    assert.deepEqual(decidePatientAccess(doctorB, patientOfDoctorA(), ALL), { allowed: false, reason: "OTHER_ETABLISSEMENT" });
  });

  it("est refusé pour un patient du même établissement suivi par un autre médecin", () => {
    assert.deepEqual(decidePatientAccess(otherDoctorA, patientOfDoctorA(), ALL), { allowed: false, reason: "NOT_FOLLOWING_DOCTOR" });
  });

  it("est refusé si son profil n'est pas actif", () => {
    const inactive: AccessActor = { ...doctorA, doctor: { ...doctorA.doctor!, status: "suspended" } };
    assert.deepEqual(decidePatientAccess(inactive, patientOfDoctorA(), ALL), { allowed: false, reason: "INACTIVE_PROFILE" });
  });

  it("est refusé s'il a le rôle sans profil médecin", () => {
    assert.deepEqual(decidePatientAccess({ ...doctorA, doctor: null }, patientOfDoctorA(), ALL), { allowed: false, reason: "NO_PROFILE" });
  });

  it("est refusé si la route n'autorise pas les médecins", () => {
    assert.deepEqual(decidePatientAccess(doctorA, patientOfDoctorA(), ["patient"]), { allowed: false, reason: "ROLE_NOT_ALLOWED" });
  });
});

describe("stagiaire", () => {
  it("accède au patient qui lui est affecté, en lecture (rôle intern)", () => {
    const decision = decidePatientAccess(internA, patientOfDoctorA({ activeAssignments: [assignedToInternA] }), ALL);
    assert.deepEqual(decision, { allowed: true, as: "intern", patientId: "pat-1", internId: "int-a", etablissementId: HOSPITAL_A, etablissementFilter: HOSPITAL_A });
  });

  it("est refusé pour un patient qui ne lui est pas affecté", () => {
    assert.deepEqual(decidePatientAccess(internA, patientOfDoctorA(), ALL), { allowed: false, reason: "NOT_ASSIGNED" });
  });

  it("est refusé quand le patient est affecté à un autre stagiaire", () => {
    const facts = patientOfDoctorA({ activeAssignments: [{ ...assignedToInternA, internId: "int-other" }] });
    assert.deepEqual(decidePatientAccess(internA, facts, ALL), { allowed: false, reason: "NOT_ASSIGNED" });
  });

  it("est refusé pour un patient d'un autre établissement", () => {
    assert.deepEqual(decidePatientAccess(internB, patientOfDoctorA({ activeAssignments: [assignedToInternA] }), ALL), { allowed: false, reason: "OTHER_ETABLISSEMENT" });
  });

  it("perd l'accès quand le patient change de médecin (affectation faite par l'ancien médecin)", () => {
    const facts = patientOfDoctorA({ doctorId: "doc-a2", activeAssignments: [assignedToInternA] });
    assert.deepEqual(decidePatientAccess(internA, facts, ALL), { allowed: false, reason: "NOT_ASSIGNED" });
  });

  it("perd l'accès quand le patient est transféré dans un autre établissement", () => {
    const facts = patientOfDoctorA({ etablissementId: HOSPITAL_B, doctorId: "doc-b", activeAssignments: [assignedToInternA] });
    assert.deepEqual(decidePatientAccess(internA, facts, ALL), { allowed: false, reason: "OTHER_ETABLISSEMENT" });
  });

  it("est refusé si son stage est clôturé (profil inactif)", () => {
    const ended: AccessActor = { ...internA, intern: { ...internA.intern!, status: "inactive" } };
    assert.deepEqual(decidePatientAccess(ended, patientOfDoctorA({ activeAssignments: [assignedToInternA] }), ALL), { allowed: false, reason: "INACTIVE_PROFILE" });
  });

  it("est refusé sur les routes d'écriture réservées au médecin", () => {
    assert.deepEqual(decidePatientAccess(internA, patientOfDoctorA({ activeAssignments: [assignedToInternA] }), ["doctor"]), { allowed: false, reason: "ROLE_NOT_ALLOWED" });
  });
});

describe("patient", () => {
  it("accède à son propre dossier sans filtre d'établissement", () => {
    assert.deepEqual(decidePatientAccess(patientUser, patientOfDoctorA(), ALL), { allowed: true, as: "patient", patientId: "pat-1", etablissementId: HOSPITAL_A, etablissementFilter: null });
  });

  it("est refusé pour le dossier d'un autre patient", () => {
    assert.deepEqual(decidePatientAccess({ ...patientUser, userId: "u-someone-else" }, patientOfDoctorA(), ALL), { allowed: false, reason: "NOT_OWNER" });
  });
});

describe("autres cas", () => {
  it("un administrateur n'a pas accès au contenu médical", () => {
    assert.deepEqual(decidePatientAccess(admin, patientOfDoctorA(), ALL), { allowed: false, reason: "ROLE_NOT_ALLOWED" });
  });

  it("un patient inexistant est refusé", () => {
    assert.deepEqual(decidePatientAccess(doctorA, null, ALL), { allowed: false, reason: "PATIENT_NOT_FOUND" });
  });
});

describe("psychologue", () => {
  it("accède au patient qui lui est relié, dans son établissement", () => {
    const decision = decidePatientAccess(psyA, patientOfDoctorA({ psychologistId: "psy-a" }), ALL);
    assert.deepEqual(decision, { allowed: true, as: "psychologist", patientId: "pat-1", psychologistId: "psy-a", etablissementId: HOSPITAL_A, etablissementFilter: HOSPITAL_A });
  });

  it("est refusé pour un patient qui ne lui est pas relié", () => {
    assert.deepEqual(decidePatientAccess(psyA, patientOfDoctorA(), ALL), { allowed: false, reason: "NOT_LINKED" });
    assert.deepEqual(decidePatientAccess(psyA, patientOfDoctorA({ psychologistId: "psy-other" }), ALL), { allowed: false, reason: "NOT_LINKED" });
  });

  it("est refusé si le patient a changé d'établissement ou si son profil est inactif", () => {
    assert.deepEqual(decidePatientAccess(psyA, patientOfDoctorA({ psychologistId: "psy-a", etablissementId: HOSPITAL_B }), ALL), { allowed: false, reason: "OTHER_ETABLISSEMENT" });
    const inactive: AccessActor = { ...psyA, psychologist: { ...psyA.psychologist!, status: "inactive" } };
    assert.deepEqual(decidePatientAccess(inactive, patientOfDoctorA({ psychologistId: "psy-a" }), ALL), { allowed: false, reason: "INACTIVE_PROFILE" });
  });

  it("n'accède pas aux routes qui ne l'autorisent pas (ex. écriture médicale)", () => {
    assert.deepEqual(decidePatientAccess(psyA, patientOfDoctorA({ psychologistId: "psy-a" }), ["doctor"]), { allowed: false, reason: "ROLE_NOT_ALLOWED" });
  });

  it("un stagiaire n'accède pas au patient par le seul lien psychologue", () => {
    assert.deepEqual(decidePatientAccess(internA, patientOfDoctorA({ psychologistId: "int-a" }), ALL), { allowed: false, reason: "NOT_ASSIGNED" });
  });
});
