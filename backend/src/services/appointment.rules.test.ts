import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { canManageAppointment, decideTransition, missedStreak, needsClosing, planMissedAppointmentAlert } from "./appointment.rules.js";

const now = new Date("2026-12-01T10:00:00Z");
const at = (iso: string) => new Date(iso);

describe("transitions de rendez-vous", () => {
  it("clôture un rendez-vous passé sans motif", () => {
    assert.deepEqual(decideTransition({ from: "SCHEDULED", to: "COMPLETED", scheduledAt: at("2026-12-01T09:00:00Z"), now }), { ok: true, noteRequired: false });
    assert.deepEqual(decideTransition({ from: "SCHEDULED", to: "MISSED", scheduledAt: at("2026-12-01T09:00:00Z"), now }), { ok: true, noteRequired: false });
  });
  it("accepte une arrivée en avance de moins d'une heure, refuse un rendez-vous futur", () => {
    assert.equal(decideTransition({ from: "SCHEDULED", to: "COMPLETED", scheduledAt: at("2026-12-01T10:45:00Z"), now }).ok, true);
    assert.equal(decideTransition({ from: "SCHEDULED", to: "MISSED", scheduledAt: at("2026-12-02T10:00:00Z"), now }).ok, false);
  });
  it("annule seulement un rendez-vous à venir, avec motif", () => {
    assert.deepEqual(decideTransition({ from: "SCHEDULED", to: "CANCELLED", scheduledAt: at("2026-12-05T10:00:00Z"), now }), { ok: true, noteRequired: true });
    assert.equal(decideTransition({ from: "COMPLETED", to: "CANCELLED", scheduledAt: at("2026-11-30T10:00:00Z"), now }).ok, false);
  });
  it("corrige une clôture avec motif, mais jamais une annulation", () => {
    assert.deepEqual(decideTransition({ from: "MISSED", to: "COMPLETED", scheduledAt: at("2026-11-30T10:00:00Z"), now }), { ok: true, noteRequired: true });
    assert.equal(decideTransition({ from: "CANCELLED", to: "COMPLETED", scheduledAt: at("2026-11-30T10:00:00Z"), now }).ok, false);
    assert.equal(decideTransition({ from: "COMPLETED", to: "SCHEDULED", scheduledAt: at("2026-11-30T10:00:00Z"), now }).ok, false);
  });
});

describe("rendez-vous à clôturer", () => {
  it("après la fin prévue seulement", () => {
    assert.equal(needsClosing({ status: "SCHEDULED", scheduledAt: at("2026-12-01T09:00:00Z"), durationMinutes: 30 }, now), true);
    assert.equal(needsClosing({ status: "SCHEDULED", scheduledAt: at("2026-12-01T09:45:00Z"), durationMinutes: 30 }, now), false);
    assert.equal(needsClosing({ status: "MISSED", scheduledAt: at("2026-12-01T08:00:00Z"), durationMinutes: 30 }, now), false);
  });
});

describe("droits", () => {
  it("le psychologue ne gère que ses séances psychologiques", () => {
    assert.equal(canManageAppointment({ as: "psychologist", userId: "psy" }, { type: "PSYCHOLOGICAL", professionalUserId: "psy" }), true);
    assert.equal(canManageAppointment({ as: "psychologist", userId: "psy" }, { type: "CONSULTATION", professionalUserId: "psy" }), false);
    assert.equal(canManageAppointment({ as: "psychologist", userId: "psy" }, { type: "PSYCHOLOGICAL", professionalUserId: "autre" }), false);
    assert.equal(canManageAppointment({ as: "doctor", userId: "doc" }, { type: "PSYCHOLOGICAL", professionalUserId: "psy" }), true);
  });
});

describe("alerte rendez-vous manqué", () => {
  const rows = [
    { status: "MISSED" as const, scheduledAt: at("2026-11-30T10:00:00Z") },
    { status: "CANCELLED" as const, scheduledAt: at("2026-11-25T10:00:00Z") },
    { status: "MISSED" as const, scheduledAt: at("2026-11-20T10:00:00Z") },
    { status: "COMPLETED" as const, scheduledAt: at("2026-11-10T10:00:00Z") },
    { status: "SCHEDULED" as const, scheduledAt: at("2026-12-10T10:00:00Z") },
  ];
  it("compte les manqués d'affilée en ignorant annulés et à venir", () => {
    assert.equal(missedStreak(rows), 2);
    assert.equal(missedStreak([{ status: "COMPLETED", scheduledAt: at("2026-12-01T08:00:00Z") }, ...rows]), 0);
  });
  it("gravité moyenne puis grave, levée quand le patient revient", () => {
    assert.equal((planMissedAppointmentAlert(1, false) as { severity: string }).severity, "MEDIUM");
    assert.equal((planMissedAppointmentAlert(2, true) as { severity: string }).severity, "HIGH");
    assert.equal(planMissedAppointmentAlert(0, true).action, "RESOLVE");
    assert.equal(planMissedAppointmentAlert(0, false).action, "NONE");
  });
});
