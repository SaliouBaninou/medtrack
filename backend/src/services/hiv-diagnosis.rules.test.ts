import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { diagnosisWarnings, stageSummary, validateDiagnosis } from "./hiv-diagnosis.rules.js";

const today = "2026-12-01";

describe("validation du diagnostic VIH", () => {
  it("accepte une fiche cohérente", () => {
    assert.equal(validateDiagnosis({ status: "CONFIRMED", diagnosedOn: "2026-10-01", confirmedOn: "2026-10-15", careEntryOn: "2026-10-20" }, today, "1990-05-01"), null);
  });
  it("refuse les dates futures, avant la naissance, ou une confirmation avant le diagnostic", () => {
    assert.match(validateDiagnosis({ status: "PRESUMPTIVE", diagnosedOn: "2027-01-01", confirmedOn: null, careEntryOn: null }, today, null)!, /futur/);
    assert.match(validateDiagnosis({ status: "PRESUMPTIVE", diagnosedOn: "1980-01-01", confirmedOn: null, careEntryOn: null }, today, "1990-05-01")!, /naissance/);
    assert.match(validateDiagnosis({ status: "CONFIRMED", diagnosedOn: "2026-10-01", confirmedOn: "2026-09-01", careEntryOn: null }, today, null)!, /précéder/);
  });
  it("exige une date de confirmation pour un diagnostic confirmé", () => {
    assert.match(validateDiagnosis({ status: "CONFIRMED", diagnosedOn: "2026-10-01", confirmedOn: null, careEntryOn: null }, today, null)!, /date de confirmation/);
  });
});

describe("avertissements", () => {
  const confirmed = { status: "CONFIRMED" as const, diagnosedOn: "2026-10-01", confirmedOn: "2026-10-15", careEntryOn: null };
  const positive = (performedOn: string, testType = "RAPID_TEST") => ({ testType, result: "POSITIVE" as const, performedOn, retractedAt: null });
  it("signale une confirmation sans test ou avec un seul test positif", () => {
    assert.deepEqual(diagnosisWarnings(confirmed, []).map((w) => w.code), ["CONFIRMED_WITHOUT_TESTS"]);
    assert.deepEqual(diagnosisWarnings(confirmed, [positive("2026-10-01")]).map((w) => w.code), ["CONFIRMED_SINGLE_POSITIVE"]);
    assert.deepEqual(diagnosisWarnings(confirmed, [positive("2026-10-01"), positive("2026-10-01", "ELISA")]), []);
  });
  it("ignore les tests retirés", () => {
    assert.deepEqual(diagnosisWarnings(confirmed, [positive("2026-10-01"), { ...positive("2026-10-02"), retractedAt: new Date() }]).map((w) => w.code), ["CONFIRMED_SINGLE_POSITIVE"]);
  });
  it("signale un résultat discordant et un test indéterminé en attente", () => {
    const tests = [positive("2026-10-01"), { testType: "ELISA", result: "NEGATIVE" as const, performedOn: "2026-10-05", retractedAt: null }];
    assert.ok(diagnosisWarnings(confirmed, tests).some((w) => w.code === "NEGATIVE_AFTER_POSITIVE"));
    assert.deepEqual(diagnosisWarnings(null, [{ testType: "RAPID_TEST", result: "INDETERMINATE", performedOn: "2026-11-01", retractedAt: null }]).map((w) => w.code), ["INDETERMINATE_PENDING"]);
  });
});

describe("stade OMS", () => {
  it("donne le dernier stade et le plus avancé, sans les évaluations retirées", () => {
    const summary = stageSummary([
      { stage: 3, assessedOn: "2026-01-10", retractedAt: null },
      { stage: 4, assessedOn: "2026-03-01", retractedAt: new Date() },
      { stage: 2, assessedOn: "2026-06-01", retractedAt: null },
    ]);
    assert.deepEqual(summary, { current: { stage: 2, assessedOn: "2026-06-01" }, highest: 3 });
    assert.deepEqual(stageSummary([]), { current: null, highest: null });
  });
});
