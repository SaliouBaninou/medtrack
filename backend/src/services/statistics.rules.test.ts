import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { summarizeLabs } from "./hiv-labs.rules.js";
import { aggregateIndicators, indicatorsBy, share, type PatientFacts } from "./statistics.rules.js";

const today = "2026-11-19";
const fact = (overrides: Partial<PatientFacts> & { vl?: number | null }): PatientFacts => {
  const { vl, ...rest } = overrides;
  const onArv = (rest.arvLine ?? null) !== null;
  const rows = vl === undefined ? [] : [{ type: "VIRAL_LOAD" as const, value: vl, belowDetection: vl === null, sampledOn: "2026-09-01" }];
  return {
    patientId: Math.random().toString(36), etablissementId: "e1", province: "ESTUAIRE", arvLine: null, changedLine: false,
    done30: 0, evaluated30: 0, intakeCategories: [], sideEffects30: 0, activeAlerts: 0,
    virology: { onArv, recentViralLoad: vl !== undefined, summary: summarizeLabs(rows, onArv ? "2025-01-01" : null, today) },
    ...rest,
  };
};

describe("statistiques agrégées", () => {
  it("ne publie pas de pourcentage sur moins de 5 patients", () => {
    assert.equal(share(2, 4), null);
    assert.equal(share(2, 5), 0.4);
  });

  it("calcule observance, lignes, virologie et prises déclarées", () => {
    const facts = [
      fact({ arvLine: 1, done30: 30, evaluated30: 30, vl: null, intakeCategories: ["PLANT"] }),
      fact({ arvLine: 1, done30: 20, evaluated30: 30, vl: null }),
      fact({ arvLine: 2, changedLine: true, done30: 10, evaluated30: 30, vl: 8000, intakeCategories: ["PLANT", "ALCOHOL"] }),
      fact({ arvLine: 1, done30: 27, evaluated30: 30, vl: 300 }),
      fact({ arvLine: 1, done30: 29, evaluated30: 30 }),
      fact({ sideEffects30: 2, activeAlerts: 1 }),
    ];
    const result = aggregateIndicators(facts);
    assert.equal(result.patients, 6);
    assert.equal(result.adherence.measuredPatients, 5);
    assert.equal(result.adherence.rate, 116 / 150);
    assert.equal(result.adherence.goodAdherence, 3);
    assert.equal(result.lines.onArv, 5);
    assert.deepEqual(result.lines.byLine, { 1: 4, 2: 1, 3: 0 });
    assert.equal(result.lines.changedShare, 0.2);
    assert.equal(result.virology.withRecentViralLoad, 4);
    assert.equal(result.virology.suppressed, 3);
    assert.equal(result.virology.testedShare, 0.8);
    // 4 patients testés : effectif trop faible pour publier la part supprimée.
    assert.equal(result.virology.suppressedShare, null);
    assert.equal(result.otherIntakes.declaring, 2);
    assert.equal(result.otherIntakes.byCategory.PLANT, 2);
    assert.equal(result.otherIntakes.byCategory.ALCOHOL, 1);
    assert.equal(result.sideEffects30, 2);
  });

  it("regroupe par clé, du plus grand groupe au plus petit", () => {
    const groups = indicatorsBy([fact({ province: "NYANGA" }), fact({}), fact({})], (item) => item.province ?? "NONE");
    assert.deepEqual(groups.map((group) => [group.key, group.indicators.patients]), [["ESTUAIRE", 2], ["NYANGA", 1]]);
  });
});

describe("rétention en soins", async () => {
  const { retentionSummary } = await import("./statistics.rules.js");
  it("ne publie rien sous 5 patients", () => {
    assert.deepEqual(retentionSummary(["ACTIVE", "DECEASED"]), { total: 2, published: false });
  });
  it("compte les statuts et la part retenue en soins", () => {
    const summary = retentionSummary(["ACTIVE", "ACTIVE", "ACTIVE", "LOST_TO_FOLLOW_UP", "DECEASED", "TRANSFERRED_OUT"]);
    assert.equal(summary.published, true);
    if (summary.published) {
      assert.equal(summary.inCare, 4);
      assert.equal(summary.counts.DECEASED, 1);
      assert.equal(summary.retainedShare, 0.5);
    }
  });
});
