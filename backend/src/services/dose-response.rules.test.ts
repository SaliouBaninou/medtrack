import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { decideResponse, type DoseState } from "./dose-response.rules.js";

const scheduledAt = new Date("2026-11-17T08:00:00Z");
const dose = (overrides: Partial<DoseState> = {}): DoseState => ({ status: "PENDING", scheduledAt, snoozeCount: 0, ...overrides });
const at = (time: string) => new Date(`2026-11-17T${time}:00Z`);

describe("decideResponse", () => {
  it("prise dans la tolérance de 30 minutes → TAKEN", () => {
    const decision = decideResponse(dose(), { type: "TAKEN", deviceTime: at("08:25"), reasonCount: 0 }, at("08:26"));
    assert.deepEqual(decision, { ok: true, status: "TAKEN", respondedAt: at("08:25"), delayMinutes: 25, snoozeCount: 0 });
  });

  it("prise après la tolérance → TAKEN_LATE avec le retard en minutes", () => {
    const decision = decideResponse(dose(), { type: "TAKEN", deviceTime: at("09:10"), reasonCount: 0 }, at("09:10"));
    assert.ok(decision.ok && decision.status === "TAKEN_LATE" && decision.delayMinutes === 70);
  });

  it("utilise l'heure de l'appareil (réponse envoyée plus tard), mais jamais une heure dans le futur", () => {
    const offline = decideResponse(dose(), { type: "TAKEN", deviceTime: at("08:05"), reasonCount: 0 }, at("11:00"));
    assert.ok(offline.ok && offline.status === "TAKEN" && offline.delayMinutes === 5);
    const future = decideResponse(dose(), { type: "TAKEN", deviceTime: at("12:00"), reasonCount: 0 }, at("08:40"));
    assert.ok(future.ok && future.delayMinutes === 40);
  });

  it("prise avancée : acceptée jusqu'à 2 heures avant, avec un retard nul", () => {
    const early = decideResponse(dose(), { type: "TAKEN", deviceTime: at("07:00"), reasonCount: 0 }, at("07:00"));
    assert.ok(early.ok && early.status === "TAKEN" && early.delayMinutes === 0);
    const tooEarly = decideResponse(dose(), { type: "TAKEN", deviceTime: at("05:00"), reasonCount: 0 }, at("05:00"));
    assert.ok(!tooEarly.ok && tooEarly.code === "TOO_EARLY");
  });

  it("non-prise : exige au moins un motif", () => {
    assert.ok(decideResponse(dose(), { type: "NOT_TAKEN", deviceTime: at("08:10"), reasonCount: 2 }, at("08:10")).ok);
    const refused = decideResponse(dose(), { type: "NOT_TAKEN", deviceTime: at("08:10"), reasonCount: 0 }, at("08:10"));
    assert.ok(!refused.ok && refused.code === "REASON_REQUIRED");
  });

  it("une prise MISSED accepte une réponse tardive", () => {
    const decision = decideResponse(dose({ status: "MISSED" }), { type: "TAKEN", deviceTime: at("09:00"), reasonCount: 0 }, at("21:00"));
    assert.ok(decision.ok && decision.status === "TAKEN_LATE");
  });

  it("la première réponse fait foi ; une prise annulée ne se renseigne pas", () => {
    for (const status of ["TAKEN", "TAKEN_LATE", "NOT_TAKEN"] as const) {
      const decision = decideResponse(dose({ status }), { type: "NOT_TAKEN", deviceTime: at("08:10"), reasonCount: 1 }, at("08:10"));
      assert.ok(!decision.ok && decision.code === "ALREADY_ANSWERED");
    }
    const cancelled = decideResponse(dose({ status: "CANCELLED" }), { type: "TAKEN", deviceTime: at("08:10"), reasonCount: 0 }, at("08:10"));
    assert.ok(!cancelled.ok && cancelled.code === "CANCELLED");
  });

  it("report : 3 fois au maximum, seulement sur une prise en attente", () => {
    const first = decideResponse(dose(), { type: "SNOOZED", deviceTime: at("08:00"), reasonCount: 0 }, at("08:00"));
    assert.deepEqual(first, { ok: true, status: "PENDING", respondedAt: null, delayMinutes: null, snoozeCount: 1 });
    const limit = decideResponse(dose({ snoozeCount: 3 }), { type: "SNOOZED", deviceTime: at("08:30"), reasonCount: 0 }, at("08:30"));
    assert.ok(!limit.ok && limit.code === "SNOOZE_LIMIT");
    const missed = decideResponse(dose({ status: "MISSED" }), { type: "SNOOZED", deviceTime: at("20:00"), reasonCount: 0 }, at("20:00"));
    assert.ok(!missed.ok && missed.code === "NOT_SNOOZABLE");
  });
});
