import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { STATUS_TRANSITIONS, blockingUnknownMedications, canRenew, isEditable, quantityInWords, renewalDates, sourceClosure, visibleToPatient } from "./prescription-lifecycle.rules.js";

const today = "2026-12-01";

describe("cycle de vie de l'ordonnance", () => {
  it("un brouillon ne s'active pas par un simple changement de statut, mais peut être abandonné", () => {
    assert.deepEqual(STATUS_TRANSITIONS.DRAFT, ["CANCELLED"]);
    assert.equal(STATUS_TRANSITIONS.COMPLETED, undefined);
    assert.ok(isEditable("DRAFT") && isEditable("PAUSED") && !isEditable("COMPLETED") && !isEditable("CANCELLED"));
  });
  it("seules les ordonnances validées sont renouvelables et visibles du patient", () => {
    assert.ok(canRenew("COMPLETED", "2026-10-01T10:00:00Z"));
    assert.ok(!canRenew("ACTIVE", null));
    assert.ok(!canRenew("CANCELLED", "2026-10-01T10:00:00Z"));
    assert.ok(visibleToPatient({ validatedAt: new Date() }) && !visibleToPatient({ validatedAt: null }));
  });
});

describe("renouvellement", () => {
  it("garde la durée et commence au lendemain d'une fin à venir", () => {
    assert.deepEqual(renewalDates({ startDate: "2026-11-01", endDate: "2026-12-10" }, today), { startDate: "2026-12-11", endDate: "2027-01-19" });
  });
  it("commence aujourd'hui si l'ordonnance est terminée ou au long cours", () => {
    assert.deepEqual(renewalDates({ startDate: "2026-09-01", endDate: "2026-09-30" }, today), { startDate: today, endDate: "2026-12-30" });
    assert.deepEqual(renewalDates({ startDate: "2026-09-01", endDate: null }, today), { startDate: today, endDate: null });
  });
  it("termine l'ordonnance d'origine au début de la nouvelle", () => {
    assert.deepEqual(sourceClosure({ status: "ACTIVE", endDate: "2026-12-31" }, today, today), { kind: "COMPLETE_NOW" });
    assert.deepEqual(sourceClosure({ status: "ACTIVE", endDate: null }, "2026-12-11", today), { kind: "END_ON", endDate: "2026-12-10" });
    assert.deepEqual(sourceClosure({ status: "PAUSED", endDate: "2026-12-05" }, "2026-12-11", today), { kind: "NONE" });
    assert.deepEqual(sourceClosure({ status: "COMPLETED", endDate: "2026-11-30" }, today, today), { kind: "NONE" });
  });
});

describe("médicaments archivés", () => {
  it("ne bloque que les médicaments nouvellement ajoutés", () => {
    assert.deepEqual(blockingUnknownMedications(["old", "new"], ["old", "other"]), ["new"]);
  });
});

describe("quantité en toutes lettres", () => {
  it("écrit les quantités simples", () => {
    assert.equal(quantityInWords("1"), "un");
    assert.equal(quantityInWords("2"), "deux");
    assert.equal(quantityInWords("0,5"), "un demi");
    assert.equal(quantityInWords("1.5"), "un et demi");
    assert.equal(quantityInWords("0.25"), "un quart");
    assert.equal(quantityInWords("2.75"), "deux et trois quarts");
  });
  it("renonce aux quantités non simples", () => {
    assert.equal(quantityInWords("5 mL"), null);
    assert.equal(quantityInWords("0.33"), null);
    assert.equal(quantityInWords("40"), null);
    assert.equal(quantityInWords("0"), null);
  });
});
