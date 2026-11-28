import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { addDays, dosesToCancel, localDateOf, occursOn, planDoses, zonedTimeToUtc, type PlanItem } from "./dose-schedule.js";

const item = (overrides: Partial<PlanItem> = {}): PlanItem => ({
  id: "item-1", medicationId: "med-1", schedule: { type: "DAILY", times: ["08:00", "20:00"] }, validFrom: new Date("2026-01-01T00:00:00Z"), ...overrides,
});
const iso = (date: Date) => date.toISOString();

describe("fuseaux horaires", () => {
  it("convertit une heure locale sans décalage (Dakar = UTC)", () => {
    assert.equal(iso(zonedTimeToUtc("2026-11-17", "08:00", "Africa/Dakar")), "2026-11-17T08:00:00.000Z");
  });
  it("tient compte du décalage du fuseau (Paris l'hiver = UTC+1, l'été = UTC+2)", () => {
    assert.equal(iso(zonedTimeToUtc("2026-01-15", "08:00", "Europe/Paris")), "2026-01-15T07:00:00.000Z");
    assert.equal(iso(zonedTimeToUtc("2026-07-15", "08:00", "Europe/Paris")), "2026-07-15T06:00:00.000Z");
  });
  it("décale vers l'avant une heure qui n'existe pas (passage à l'heure d'été)", () => {
    assert.equal(iso(zonedTimeToUtc("2026-03-29", "02:30", "Europe/Paris")), "2026-03-29T01:30:00.000Z");
  });
  it("donne la date locale d'un instant", () => {
    assert.equal(localDateOf(new Date("2026-11-17T23:30:00Z"), "Africa/Dakar"), "2026-11-17");
    assert.equal(localDateOf(new Date("2026-11-17T23:30:00Z"), "Europe/Paris"), "2026-11-18");
  });
  it("ajoute des jours en franchissant les mois et les années", () => {
    assert.equal(addDays("2026-12-30", 3), "2027-01-02");
  });
});

describe("occursOn", () => {
  it("WEEKLY : 1 = lundi, 7 = dimanche", () => {
    const schedule = { type: "WEEKLY" as const, days: [1, 7], times: ["08:00"] };
    assert.equal(occursOn(schedule, "2026-11-16", "2026-11-01"), true); // lundi
    assert.equal(occursOn(schedule, "2026-11-22", "2026-11-01"), true); // dimanche
    assert.equal(occursOn(schedule, "2026-11-17", "2026-11-01"), false); // mardi
  });
  it("INTERVAL : compte à partir du début de l'ordonnance", () => {
    const schedule = { type: "INTERVAL" as const, everyDays: 3, times: ["08:00"] };
    assert.equal(occursOn(schedule, "2026-11-10", "2026-11-10"), true);
    assert.equal(occursOn(schedule, "2026-11-13", "2026-11-10"), true);
    assert.equal(occursOn(schedule, "2026-11-14", "2026-11-10"), false);
    assert.equal(occursOn(schedule, "2026-11-07", "2026-11-10"), false);
  });
});

describe("planDoses", () => {
  const base = { prescription: { startDate: "2026-11-01", endDate: null }, timeZone: "Africa/Dakar" };

  it("génère 14 jours de prises, sans aucune prise passée", () => {
    const doses = planDoses({ ...base, items: [item()], now: new Date("2026-11-17T12:00:00Z") });
    // 17/11 : seule 20:00 est à venir ; puis 13 jours complets à 2 prises.
    assert.equal(doses.length, 1 + 13 * 2);
    assert.equal(iso(doses[0]!.scheduledAt), "2026-11-17T20:00:00.000Z");
    assert.equal(doses.at(-1)!.localDate, "2026-11-30");
    assert.ok(doses.every((dose) => dose.scheduledAt > new Date("2026-11-17T12:00:00Z")));
  });

  it("le délai de réponse est la prise suivante, au plus 12 heures après", () => {
    const doses = planDoses({ ...base, items: [item({ schedule: { type: "DAILY", times: ["08:00", "12:00"] } })], now: new Date("2026-11-17T00:00:00Z"), horizonDays: 2 });
    assert.equal(iso(doses[0]!.responseDeadlineAt), "2026-11-17T12:00:00.000Z"); // 08:00 → prise suivante à 12:00
    assert.equal(iso(doses[1]!.responseDeadlineAt), "2026-11-18T00:00:00.000Z"); // 12:00 → plafond de 12 h
    // La dernière prise de la fenêtre connaît aussi sa prise suivante, hors fenêtre.
    assert.equal(iso(doses.at(-2)!.responseDeadlineAt), "2026-11-18T12:00:00.000Z");
  });

  it("respecte la date de fin et la date de début de l'ordonnance", () => {
    const doses = planDoses({ ...base, prescription: { startDate: "2026-11-20", endDate: "2026-11-21" }, items: [item()], now: new Date("2026-11-17T00:00:00Z") });
    assert.deepEqual([...new Set(doses.map((dose) => dose.localDate))], ["2026-11-20", "2026-11-21"]);
    // Dernière prise de l'ordonnance : pas de prise suivante, plafond de 12 h.
    assert.equal(iso(doses.at(-1)!.responseDeadlineAt), "2026-11-22T08:00:00.000Z");
  });

  it("ne crée rien avant l'entrée en vigueur d'une nouvelle version de ligne", () => {
    const doses = planDoses({ ...base, items: [item({ validFrom: new Date("2026-11-18T09:00:00Z") })], now: new Date("2026-11-17T00:00:00Z"), horizonDays: 3 });
    assert.equal(iso(doses[0]!.scheduledAt), "2026-11-18T20:00:00.000Z");
  });

  it("produit l'heure locale du patient, stockée en UTC", () => {
    const doses = planDoses({ prescription: { startDate: "2026-06-01", endDate: null }, timeZone: "Europe/Paris", items: [item({ schedule: { type: "DAILY", times: ["08:00"] } })], now: new Date("2026-07-01T00:00:00Z"), horizonDays: 1 });
    assert.equal(doses.length, 1);
    assert.equal(doses[0]!.localTime, "08:00");
    assert.equal(iso(doses[0]!.scheduledAt), "2026-07-01T06:00:00.000Z");
  });

  it("est déterministe : relancer donne les mêmes prises (pas de doublon)", () => {
    const input = { ...base, items: [item()], now: new Date("2026-11-17T12:00:00Z") };
    assert.deepEqual(planDoses(input), planDoses(input));
  });
});

describe("dosesToCancel", () => {
  const now = new Date("2026-11-17T12:00:00Z");
  it("annule les prises futures en attente qui ne sont plus voulues, sans toucher au passé ni aux réponses", () => {
    const at = (value: string) => new Date(value);
    const existing = [
      { id: "past", prescriptionItemId: "old", scheduledAt: at("2026-11-17T08:00:00Z"), status: "PENDING" },
      { id: "answered", prescriptionItemId: "old", scheduledAt: at("2026-11-18T08:00:00Z"), status: "TAKEN" },
      { id: "obsolete", prescriptionItemId: "old", scheduledAt: at("2026-11-18T20:00:00Z"), status: "PENDING" },
      { id: "kept", prescriptionItemId: "item-1", scheduledAt: at("2026-11-17T20:00:00Z"), status: "PENDING" },
    ];
    const desired = planDoses({ prescription: { startDate: "2026-11-01", endDate: null }, timeZone: "Africa/Dakar", items: [item()], now, horizonDays: 1 });
    assert.deepEqual(dosesToCancel(existing, desired, now).map((dose) => dose.id), ["obsolete"]);
  });
});
