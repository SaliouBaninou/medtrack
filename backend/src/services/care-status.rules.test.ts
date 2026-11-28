import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { FILE_NUMBER_PATTERN, leavesCare, ltfuSuggestion, normalizeFileNumber, validateStatusChange, type StatusChange } from "./care-status.rules.js";

const today = "2026-12-01";
const change = (overrides: Partial<StatusChange> = {}): StatusChange => ({ current: "ACTIVE", currentSince: "2026-01-10", next: "STOPPED", effectiveOn: "2026-11-20", details: null, correction: false, ...overrides });

describe("changement de statut de suivi", () => {
  it("accepte un changement cohérent", () => {
    assert.equal(validateStatusChange(change(), today, "1990-01-01"), null);
    assert.equal(validateStatusChange(change({ next: "TRANSFERRED_OUT", details: "CHU de Libreville" }), today, null), null);
  });
  it("refuse le même statut, une date future, avant la naissance ou avant le statut actuel", () => {
    assert.match(validateStatusChange(change({ next: "ACTIVE" }), today, null)!, /déjà/);
    assert.match(validateStatusChange(change({ effectiveOn: "2027-01-01" }), today, null)!, /futur/);
    assert.match(validateStatusChange(change({ effectiveOn: "1980-01-01", currentSince: null }), today, "1990-01-01")!, /naissance/);
    assert.match(validateStatusChange(change({ effectiveOn: "2026-01-01" }), today, null)!, /précéder/);
  });
  it("exige la destination d'un transfert", () => {
    assert.match(validateStatusChange(change({ next: "TRANSFERRED_OUT", details: " " }), today, null)!, /destination/);
  });
  it("ne quitte le décès que par une correction", () => {
    assert.match(validateStatusChange(change({ current: "DECEASED", next: "ACTIVE" }), today, null)!, /correction/);
    assert.equal(validateStatusChange(change({ current: "DECEASED", currentSince: "2026-11-25", next: "ACTIVE", effectiveOn: "2026-11-01", correction: true }), today, null), null);
    assert.match(validateStatusChange(change({ correction: true }), today, null)!, /annulation d'un décès/);
  });
  it("arrête le traitement seulement en sortie de suivi", () => {
    assert.deepEqual((["ACTIVE", "LOST_TO_FOLLOW_UP", "TRANSFERRED_OUT", "STOPPED", "DECEASED"] as const).map(leavesCare), [false, false, true, true, true]);
  });
});

describe("numéro de dossier", () => {
  it("normalise et valide", () => {
    assert.equal(normalizeFileNumber("  TARV  2026/014 "), "TARV 2026/014");
    assert.equal(normalizeFileNumber("   "), null);
    assert.ok(FILE_NUMBER_PATTERN.test("LBV-0042"));
    assert.ok(!FILE_NUMBER_PATTERN.test("-0042"));
    assert.ok(!FILE_NUMBER_PATTERN.test("A<script>"));
  });
});

describe("suggestion « perdu de vue »", () => {
  const now = new Date("2026-12-01T10:00:00Z");
  const missed = new Date("2026-10-20T09:00:00Z");
  it("suggère après plus de 28 jours sans contact", () => {
    assert.deepEqual(ltfuSuggestion({ careStatus: "ACTIVE", lastMissedAt: missed, lastContactAt: new Date("2026-10-01T00:00:00Z") }, now), { missedAt: missed.toISOString(), days: 42 });
  });
  it("ne suggère rien avant 28 jours, après un contact, ou hors suivi actif", () => {
    assert.equal(ltfuSuggestion({ careStatus: "ACTIVE", lastMissedAt: new Date("2026-11-10T00:00:00Z"), lastContactAt: null }, now), null);
    assert.equal(ltfuSuggestion({ careStatus: "ACTIVE", lastMissedAt: missed, lastContactAt: new Date("2026-10-25T00:00:00Z") }, now), null);
    assert.equal(ltfuSuggestion({ careStatus: "LOST_TO_FOLLOW_UP", lastMissedAt: missed, lastContactAt: null }, now), null);
    assert.equal(ltfuSuggestion({ careStatus: "ACTIVE", lastMissedAt: null, lastContactAt: null }, now), null);
  });
});
