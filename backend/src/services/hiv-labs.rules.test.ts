import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { addMonths, cd4Status, desiredLabAlerts, failureSuspected, nextViralLoadDue, planLabAlert, summarizeLabs, viralLoadStatus, virologyStatistics, type LabRow } from "./hiv-labs.rules.js";

const vl = (value: number | null, sampledOn: string): LabRow => ({ type: "VIRAL_LOAD", value, belowDetection: value === null, sampledOn });
const cd4 = (value: number, sampledOn: string): LabRow => ({ type: "CD4", value, belowDetection: false, sampledOn });

describe("classement des résultats", () => {
  it("classe la charge virale selon les seuils 50 et 1000 copies/mL", () => {
    assert.equal(viralLoadStatus({ value: null, belowDetection: true }), "UNDETECTABLE");
    assert.equal(viralLoadStatus({ value: 50, belowDetection: false }), "UNDETECTABLE");
    assert.equal(viralLoadStatus({ value: 51, belowDetection: false }), "LOW_LEVEL");
    assert.equal(viralLoadStatus({ value: 1000, belowDetection: false }), "LOW_LEVEL");
    assert.equal(viralLoadStatus({ value: 1001, belowDetection: false }), "UNSUPPRESSED");
  });

  it("classe les CD4 (maladie avancée sous 200)", () => {
    assert.equal(cd4Status(150), "ADVANCED");
    assert.equal(cd4Status(200), "LOW");
    assert.equal(cd4Status(650), "NORMAL");
  });

  it("ajoute des mois à une date", () => {
    assert.equal(addMonths("2026-01-15", 6), "2026-07-15");
    assert.equal(addMonths("2026-11-19", 3), "2027-02-19");
  });
});

describe("échec virologique et calendrier", () => {
  it("suspecte un échec après deux charges virales consécutives non supprimées", () => {
    assert.equal(failureSuspected([vl(5000, "2026-03-01")]), false);
    assert.equal(failureSuspected([vl(5000, "2026-03-01"), vl(null, "2026-06-01")]), false);
    assert.equal(failureSuspected([vl(5000, "2026-03-01"), vl(12000, "2026-06-01"), cd4(300, "2026-07-01")]), true);
  });

  it("programme la charge virale : 6 mois après le début, puis 12 mois, 3 mois si détectable", () => {
    assert.equal(nextViralLoadDue([], null), null);
    assert.equal(nextViralLoadDue([], "2026-01-10"), "2026-07-10");
    assert.equal(nextViralLoadDue([vl(null, "2026-07-01")], "2026-01-10"), "2027-07-01");
    assert.equal(nextViralLoadDue([vl(400, "2026-07-01")], "2026-01-10"), "2026-10-01");
    // Une charge virale antérieure au traitement ARV ne compte pas.
    assert.equal(nextViralLoadDue([vl(90000, "2025-12-01")], "2026-01-10"), "2026-07-10");
  });

  it("signale une charge virale en retard", () => {
    assert.equal(summarizeLabs([vl(null, "2025-06-01")], "2025-01-01", "2026-11-19").viralLoad.overdue, true);
    assert.equal(summarizeLabs([vl(null, "2026-06-01")], "2025-01-01", "2026-11-19").viralLoad.overdue, false);
  });
});

describe("alertes biologiques", () => {
  it("alerte sur une charge virale non supprimée, plus fort en cas d'échec suspecté", () => {
    assert.equal(desiredLabAlerts([vl(null, "2026-06-01")]).VIROLOGICAL, null);
    assert.equal(desiredLabAlerts([vl(4000, "2026-06-01")]).VIROLOGICAL?.severity, "MEDIUM");
    const failure = desiredLabAlerts([vl(4000, "2026-06-01"), vl(9000, "2026-09-01")]).VIROLOGICAL;
    assert.equal(failure?.severity, "HIGH");
    assert.match(failure!.title, /Échec virologique/);
  });

  it("alerte sur des CD4 sous 200, seulement le dernier résultat compte", () => {
    assert.equal(desiredLabAlerts([cd4(150, "2026-06-01")]).LOW_CD4?.severity, "HIGH");
    assert.equal(desiredLabAlerts([cd4(150, "2026-06-01"), cd4(320, "2026-09-01")]).LOW_CD4, null);
  });

  it("crée, met à jour, rouvre ou lève l'alerte", () => {
    const medium = desiredLabAlerts([vl(4000, "2026-06-01")]).VIROLOGICAL;
    const high = desiredLabAlerts([vl(4000, "2026-06-01"), vl(9000, "2026-09-01")]).VIROLOGICAL;
    assert.equal(planLabAlert(medium, null, "").action, "CREATE");
    assert.equal(planLabAlert(null, null, "").action, "NONE");
    const active = { id: "a", status: "ACKNOWLEDGED" as const, severity: "MEDIUM", data: medium!.data };
    assert.equal(planLabAlert(medium, active, "").action, "NONE");
    const plan = planLabAlert(high, active, "");
    assert.equal(plan.action, "UPDATE");
    if (plan.action === "UPDATE") assert.equal(plan.reopen, true);
    assert.equal(planLabAlert(null, active, "Indétectable").action, "RESOLVE");
  });
});

describe("virologyStatistics", () => {
  it("compte les patients sous ARV testés, supprimés, en retard et en échec", () => {
    const today = "2026-11-19";
    const stats = virologyStatistics([
      { onArv: true, recentViralLoad: true, summary: summarizeLabs([vl(null, "2026-06-01")], "2025-01-01", today) },
      { onArv: true, recentViralLoad: true, summary: summarizeLabs([vl(3000, "2026-03-01"), vl(8000, "2026-07-01")], "2025-01-01", today) },
      { onArv: true, recentViralLoad: false, summary: summarizeLabs([cd4(120, "2026-10-01")], "2025-01-01", today) },
      { onArv: false, recentViralLoad: false, summary: summarizeLabs([], null, today) },
    ]);
    assert.deepEqual(stats, { onArv: 3, withRecentViralLoad: 2, suppressed: 1, undetectable: 1, overdue: 2, failureSuspected: 1, advancedDisease: 1 });
  });
});
