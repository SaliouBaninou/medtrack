import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { decideTreatmentLine, lineStatistics, type LineHistoryRow } from "./treatment-line.rules.js";

describe("decideTreatmentLine", () => {
  it("n'accepte pas de ligne sur une ordonnance sans ARV", () => {
    assert.deepEqual(decideTreatmentLine({ containsArv: false, requestedLine: null, currentLine: null }), { ok: true, line: null, record: null });
    assert.equal((decideTreatmentLine({ containsArv: false, requestedLine: 1, currentLine: null }) as { code: string }).code, "LINE_ONLY_FOR_ARV");
  });

  it("exige la ligne dès qu'un ARV est prescrit", () => {
    assert.equal((decideTreatmentLine({ containsArv: true, requestedLine: undefined, currentLine: null }) as { code: string }).code, "ARV_LINE_REQUIRED");
  });

  it("enregistre la mise en place de la première ligne", () => {
    assert.deepEqual(decideTreatmentLine({ containsArv: true, requestedLine: 1, currentLine: null }), {
      ok: true, line: 1, record: { fromLine: null, toLine: 1, reason: "INITIAL", note: null },
    });
  });

  it("n'enregistre rien quand la ligne ne change pas", () => {
    assert.deepEqual(decideTreatmentLine({ containsArv: true, requestedLine: 1, currentLine: 1 }), { ok: true, line: 1, record: null });
  });

  it("exige une cause pour changer de ligne, et une précision pour « autre »", () => {
    assert.equal((decideTreatmentLine({ containsArv: true, requestedLine: 2, currentLine: 1 }) as { code: string }).code, "LINE_CHANGE_REASON_REQUIRED");
    assert.equal((decideTreatmentLine({ containsArv: true, requestedLine: 2, currentLine: 1, change: { reason: "OTHER", note: " " } }) as { code: string }).code, "LINE_CHANGE_NOTE_REQUIRED");
    assert.deepEqual(decideTreatmentLine({ containsArv: true, requestedLine: 2, currentLine: 1, change: { reason: "TREATMENT_FAILURE", note: "Charge virale > 1000 copies/ml" } }), {
      ok: true, line: 2, record: { fromLine: 1, toLine: 2, reason: "TREATMENT_FAILURE", note: "Charge virale > 1000 copies/ml" },
    });
  });
});

describe("lineStatistics", () => {
  const at = (day: number) => new Date(Date.UTC(2026, 0, day));
  const history: LineHistoryRow[] = [
    { patientId: "a", fromLine: null, toLine: 1, reason: "INITIAL", createdAt: at(1) },
    { patientId: "b", fromLine: null, toLine: 1, reason: "INITIAL", createdAt: at(1) },
    { patientId: "b", fromLine: 1, toLine: 2, reason: "TREATMENT_FAILURE", createdAt: at(5) },
    { patientId: "c", fromLine: null, toLine: 1, reason: "INITIAL", createdAt: at(2) },
    { patientId: "c", fromLine: 1, toLine: 2, reason: "ADVERSE_EFFECTS", createdAt: at(3) },
    { patientId: "c", fromLine: 2, toLine: 1, reason: "TREATMENT_FAILURE", createdAt: at(9) },
  ];

  it("compte chaque patient dans sa dernière ligne", () => {
    const stats = lineStatistics(history);
    assert.equal(stats.patientsOnArv, 3);
    assert.deepEqual(stats.byLine, { 1: 2, 2: 1, 3: 0 });
  });

  it("compte les patients ayant changé de ligne et les causes", () => {
    const stats = lineStatistics(history);
    assert.equal(stats.changedPatients, 2);
    assert.deepEqual(stats.reasons, [{ reason: "TREATMENT_FAILURE", count: 2 }, { reason: "ADVERSE_EFFECTS", count: 1 }]);
  });
});
