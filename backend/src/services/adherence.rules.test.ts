import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dailySeries, failureStreak, planAlerts, sideEffectAlertSeverity, summarize, type DoseFact, type DoseOutcome } from "./adherence.rules.js";

let hour = 0;
const dose = (status: DoseOutcome, localDate = "2026-11-17"): DoseFact => ({ status, localDate, scheduledAt: new Date(Date.UTC(2026, 10, 1, hour++)) });
const doses = (...statuses: DoseOutcome[]) => statuses.map((status) => dose(status));

describe("summarize", () => {
  it("compte les prises en retard comme effectuées, ignore les attentes et les annulations", () => {
    const summary = summarize(doses("TAKEN", "TAKEN_LATE", "NOT_TAKEN", "MISSED", "PENDING", "CANCELLED"));
    assert.equal(summary.evaluated, 4);
    assert.equal(summary.rate, 0.5);
    assert.equal(summary.onTimeRate, 0.5);
    assert.equal(summary.pending, 1);
  });
  it("sans prise évaluable : observance inconnue, pas 0 %", () => {
    assert.equal(summarize(doses("PENDING", "CANCELLED")).rate, null);
  });
});

describe("failureStreak", () => {
  it("compte les échecs les plus récents d'affilée, en ignorant les prises en attente", () => {
    assert.equal(failureStreak(doses("TAKEN", "MISSED", "NOT_TAKEN", "MISSED", "PENDING")), 3);
    assert.equal(failureStreak(doses("MISSED", "MISSED", "TAKEN_LATE")), 0);
    assert.equal(failureStreak([]), 0);
  });
});

describe("dailySeries", () => {
  it("résume chaque jour, y compris les jours sans prise", () => {
    const series = dailySeries([dose("TAKEN", "2026-11-16"), dose("MISSED", "2026-11-16"), dose("TAKEN", "2026-11-17")], ["2026-11-15", "2026-11-16", "2026-11-17"]);
    assert.deepEqual(series.map((day) => day.rate), [null, 0.5, 1]);
  });
});

const week = (taken: number, failed: number) => summarize([...Array(taken).fill("TAKEN"), ...Array(failed).fill("MISSED")].map((status) => dose(status)));

describe("planAlerts", () => {
  it("crée une alerte grave après 3 prises manquées d'affilée", () => {
    const plan = planAlerts(week(30, 3), 3, []); // observance 91 % : seule la série déclenche
    assert.equal(plan.create.length, 1);
    assert.equal(plan.create[0]!.type, "CONSECUTIVE_MISSED");
    assert.equal(plan.create[0]!.severity, "HIGH");
  });
  it("ne répète pas : une alerte déjà active n'est pas recréée à la prise manquée suivante", () => {
    const plan = planAlerts(week(30, 4), 4, [{ id: "a1", type: "CONSECUTIVE_MISSED", severity: "HIGH" }]);
    assert.deepEqual(plan, { create: [], escalate: [], resolve: [] });
  });
  it("lève l'alerte de série dès que le patient reprend son traitement", () => {
    const plan = planAlerts(week(10, 3), 0, [{ id: "a1", type: "CONSECUTIVE_MISSED", severity: "HIGH" }]);
    assert.deepEqual(plan.resolve.map((item) => item.id), ["a1"]);
  });
  it("observance faible : moyenne sous 80 %, grave sous 50 %, et s'aggrave sans doublon", () => {
    assert.equal(planAlerts(week(7, 3), 0, []).create[0]!.severity, "MEDIUM");
    assert.equal(planAlerts(week(4, 6), 0, []).create.find((item) => item.type === "LOW_ADHERENCE")!.severity, "HIGH");
    const escalation = planAlerts(week(4, 6), 0, [{ id: "a2", type: "LOW_ADHERENCE", severity: "MEDIUM" }]);
    assert.deepEqual(escalation.escalate.map((item) => [item.id, item.to.severity]), [["a2", "HIGH"]]);
    assert.equal(escalation.create.length, 0);
  });
  it("ne juge pas l'observance sur trop peu de prises", () => {
    assert.equal(planAlerts(week(1, 3), 0, []).create.length, 0);
  });
  it("lève l'alerte d'observance seulement au-dessus de 85 % (pas de va-et-vient autour de 80 %)", () => {
    const active = [{ id: "a2", type: "LOW_ADHERENCE" as const, severity: "MEDIUM" as const }];
    assert.equal(planAlerts(week(41, 9), 0, active).resolve.length, 0); // 82 %
    assert.equal(planAlerts(week(9, 1), 0, active).resolve.length, 1); // 90 %
  });
});

describe("sideEffectAlertSeverity", () => {
  it("un effet sévère donne une alerte grave", () => {
    assert.equal(sideEffectAlertSeverity("SEVERE"), "HIGH");
    assert.equal(sideEffectAlertSeverity("MILD"), "LOW");
  });
});
