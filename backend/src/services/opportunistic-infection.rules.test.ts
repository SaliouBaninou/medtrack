import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { evocativeStage, infectionWarnings, validateInfection, type InfectionFacts, type InfectionRecord } from "./opportunistic-infection.rules.js";

const today = "2026-12-01";
const base: InfectionFacts = { condition: "TUBERCULOSIS_PULMONARY", otherName: null, certainty: "CONFIRMED", status: "ACTIVE", onsetOn: "2026-10-20", diagnosedOn: "2026-11-01", endedOn: null, treatmentStartedOn: "2026-11-02", treatmentEndedOn: null };
const record = (overrides: Partial<InfectionRecord> = {}): InfectionRecord => ({ ...base, id: "oi-1", retractedAt: null, ...overrides });

describe("validation des infections opportunistes", () => {
  it("accepte un épisode cohérent", () => {
    assert.equal(validateInfection(base, today, "1990-01-01"), null);
    assert.equal(validateInfection({ ...base, status: "RESOLVED", endedOn: "2026-11-30", treatmentEndedOn: "2026-11-30" }, today, null), null);
  });
  it("exige le nom d'une affection « autre »", () => {
    assert.match(validateInfection({ ...base, condition: "OTHER", otherName: "  " }, today, null)!, /Précisez/);
  });
  it("exige une date de fin hors épisode en cours, et l'interdit pour un épisode en cours", () => {
    assert.match(validateInfection({ ...base, status: "RESOLVED" }, today, null)!, /résolution/);
    assert.match(validateInfection({ ...base, certainty: "SUSPECTED", status: "RULED_OUT" }, today, null)!, /écartée/);
    assert.match(validateInfection({ ...base, endedOn: "2026-11-20" }, today, null)!, /en cours/);
  });
  it("n'écarte pas une affection confirmée", () => {
    assert.match(validateInfection({ ...base, status: "RULED_OUT", endedOn: "2026-11-20" }, today, null)!, /confirmée/);
  });
  it("refuse les dates futures, avant la naissance ou dans le mauvais ordre", () => {
    assert.match(validateInfection({ ...base, diagnosedOn: "2027-01-01" }, today, null)!, /futur/);
    assert.match(validateInfection({ ...base, onsetOn: "1980-01-01" }, today, "1990-01-01")!, /naissance/);
    assert.match(validateInfection({ ...base, onsetOn: "2026-11-05" }, today, null)!, /symptômes/);
    assert.match(validateInfection({ ...base, status: "RESOLVED", endedOn: "2026-10-01" }, today, null)!, /précéder le diagnostic/);
    assert.match(validateInfection({ ...base, treatmentStartedOn: null, treatmentEndedOn: "2026-11-20" }, today, null)!, /début du traitement/);
    assert.match(validateInfection({ ...base, treatmentEndedOn: "2026-11-01" }, today, null)!, /fin du traitement/);
  });
});

describe("avertissements des infections opportunistes", () => {
  it("signale une affection évocatrice d'un stade plus avancé que le stade enregistré", () => {
    const infections = [record({ condition: "CRYPTOCOCCOSIS" })];
    assert.equal(evocativeStage(infections), 4);
    assert.deepEqual(infectionWarnings(infections, 3, today).map((item) => item.code), ["STAGE_NOT_UPDATED"]);
    assert.deepEqual(infectionWarnings(infections, null, today).map((item) => item.code), ["STAGE_NOT_UPDATED"]);
    assert.deepEqual(infectionWarnings(infections, 4, today), []);
  });
  it("ignore les affections écartées, retirées ou « autre » pour le stade", () => {
    assert.equal(evocativeStage([record({ condition: "KAPOSI_SARCOMA", certainty: "SUSPECTED", status: "RULED_OUT", endedOn: "2026-11-10" }), record({ condition: "PML", retractedAt: new Date() }), record({ condition: "OTHER", otherName: "X" })]), null);
  });
  it("garde le stade évoqué par un épisode résolu", () => {
    assert.equal(evocativeStage([record({ status: "RESOLVED", endedOn: "2026-11-30" })]), 3);
  });
  it("signale une suspicion qui dure et une affection confirmée sans traitement", () => {
    const codes = infectionWarnings([record({ id: "a", certainty: "SUSPECTED", diagnosedOn: "2026-10-01", onsetOn: null }), record({ id: "b", treatmentStartedOn: null })], 4, today).map((item) => `${item.code}:${item.infectionId}`);
    assert.deepEqual(codes, ["SUSPECTED_TOO_LONG:a", "ACTIVE_WITHOUT_TREATMENT:b"]);
  });
  it("ne signale rien pour un épisode clos", () => {
    assert.deepEqual(infectionWarnings([record({ status: "RESOLVED", endedOn: "2026-11-30", treatmentStartedOn: null })], 3, today), []);
  });
});
