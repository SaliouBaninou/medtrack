import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { normalizeSchedule, planLineChanges, type CurrentLine } from "./prescription-lines.js";

const line = (overrides: Partial<CurrentLine> = {}): CurrentLine => ({
  id: "item-1", lineageId: "lin-1", version: 1, medicationId: "med-1", doseQuantity: "1", doseUnit: "comprimé",
  schedule: { type: "DAILY", times: ["08:00", "20:00"] }, instructions: null, ...overrides,
});
const ids = () => { let n = 0; return () => `new-${++n}`; };

describe("planLineChanges", () => {
  it("garde une ligne inchangée, même si les heures sont saisies dans un autre ordre", () => {
    const plan = planLineChanges([line()], [{ lineageId: "lin-1", medicationId: "med-1", doseQuantity: "1", doseUnit: "comprimé", schedule: { type: "DAILY", times: ["20:00", "08:00"] } }], ids());
    assert.ok(plan.ok);
    if (plan.ok) { assert.equal(plan.keep.length, 1); assert.equal(plan.close.length, 0); assert.equal(plan.create.length, 0); }
  });

  it("ferme la version courante et crée la version suivante quand la dose change", () => {
    const plan = planLineChanges([line({ version: 2 })], [{ lineageId: "lin-1", medicationId: "med-1", doseQuantity: "2", doseUnit: "comprimé", schedule: { type: "DAILY", times: ["08:00", "20:00"] } }], ids());
    assert.ok(plan.ok);
    if (plan.ok) {
      assert.deepEqual(plan.close.map((l) => l.id), ["item-1"]);
      assert.equal(plan.create[0]!.lineageId, "lin-1");
      assert.equal(plan.create[0]!.version, 3);
    }
  });

  it("ferme une ligne retirée de l'ordonnance et crée les nouvelles lignes", () => {
    const plan = planLineChanges([line()], [{ medicationId: "med-2", doseQuantity: "1", doseUnit: "gélule", schedule: { type: "WEEKLY", days: [5, 1], times: ["09:00"] } }], ids());
    assert.ok(plan.ok);
    if (plan.ok) {
      assert.deepEqual(plan.close.map((l) => l.id), ["item-1"]);
      assert.deepEqual(plan.create[0], { medicationId: "med-2", doseQuantity: "1", doseUnit: "gélule", schedule: { type: "WEEKLY", days: [1, 5], times: ["09:00"] }, lineageId: "new-1", version: 1 });
    }
  });

  it("refuse une ligne qui n'appartient pas à l'ordonnance", () => {
    const plan = planLineChanges([line()], [{ lineageId: "lin-autre", medicationId: "med-1", doseQuantity: "1", doseUnit: "comprimé", schedule: { type: "DAILY", times: ["08:00"] } }], ids());
    assert.equal(plan.ok, false);
  });

  it("refuse la même ligne envoyée deux fois", () => {
    const same = { lineageId: "lin-1", medicationId: "med-1", doseQuantity: "1", doseUnit: "comprimé", schedule: { type: "DAILY" as const, times: ["08:00", "20:00"] } };
    assert.equal(planLineChanges([line()], [same, same], ids()).ok, false);
  });
});

describe("normalizeSchedule", () => {
  it("trie les heures et les jours", () => {
    assert.deepEqual(normalizeSchedule({ type: "WEEKLY", days: [7, 3, 1], times: ["21:00", "07:30"] }), { type: "WEEKLY", days: [1, 3, 7], times: ["07:30", "21:00"] });
  });
});
