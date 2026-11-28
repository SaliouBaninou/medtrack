import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { comparable, diffEntry, toColumnValues } from "./record-revision.rules.js";

describe("diffEntry", () => {
  const fields = ["status", "severity", "notes", "measuredAt"] as const;

  it("ne retient que les champs envoyés qui changent", () => {
    const diff = diffEntry({ status: "SUSPECTED", severity: "MILD", notes: "x" }, { status: "CONFIRMED", severity: "MILD" }, fields);
    assert.deepEqual(diff.changedFields, ["status"]);
    assert.deepEqual(diff.previousValues, { status: "SUSPECTED" });
    assert.deepEqual(diff.newValues, { status: "CONFIRMED" });
  });

  it("ignore un champ absent et traite null comme un effacement", () => {
    const diff = diffEntry({ status: "SUSPECTED", notes: "ancienne note" }, { notes: null }, fields);
    assert.deepEqual(diff.changedFields, ["notes"]);
    assert.deepEqual(diff.newValues, { notes: null });
  });

  it("considère chaîne vide et null comme identiques", () => {
    assert.equal(diffEntry({ notes: null }, { notes: "" }, fields).changedFields.length, 0);
  });

  it("compare les horodatages à l'instant près", () => {
    const current = { measuredAt: new Date("2026-11-20T08:30:00.000Z") };
    assert.equal(diffEntry(current, { measuredAt: "2026-11-20T08:30:00Z" }, fields, ["measuredAt"]).changedFields.length, 0);
    const diff = diffEntry(current, { measuredAt: "2026-11-20T09:30:00Z" }, fields, ["measuredAt"]);
    assert.deepEqual(diff.previousValues, { measuredAt: "2026-11-20T08:30:00.000Z" });
  });

  it("ignore les champs non modifiables", () => {
    assert.equal(diffEntry({ patientId: "a" }, { patientId: "b" }, fields).changedFields.length, 0);
  });
});

describe("toColumnValues", () => {
  it("rend des Date pour les horodatages et garde null", () => {
    const values = toColumnValues({ measuredAt: "2026-11-20T09:30:00.000Z", notes: null }, ["measuredAt"]);
    assert.ok(values.measuredAt instanceof Date);
    assert.equal(values.notes, null);
  });
  it("comparable garde les valeurs simples", () => assert.equal(comparable("ACTIVE"), "ACTIVE"));
});
