import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ageBand, buildSafetyContext, buildSummaryContext, identifierLeaks, jsonValues, isPrivateHost, keepKnownExplanations, relativeDate, takeRateSlot, type SummaryFacts,
} from "./ai-context.rules.js";
import type { SafetyReport } from "./drug-safety.rules.js";

const TODAY = "2026-11-28";

const facts = (): SummaryFacts => ({
  dateOfBirth: "1990-05-12", gender: "Féminin", careStatus: "ACTIVE", careStatusSince: "2024-01-10",
  diagnosis: { status: "CONFIRMED", hivType: "HIV_1", diagnosedOn: "2023-12-01", careEntryOn: "2024-01-10" },
  whoStage: { stage: 2, assessedOn: "2026-06-01" },
  arvLine: 1,
  treatments: [{ medication: "TLD", inn: "ténofovir/lamivudine/dolutégravir", doseQuantity: "1", doseUnit: "comprimé", schedule: { type: "DAILY", times: ["08:00"] }, prescriptionStatus: "ACTIVE", startDate: "2026-09-01" }],
  adherence30d: { evaluated: 30, taken: 25, takenLate: 2, notTaken: 1, missed: 2, rate: 0.9 },
  labs: [{ type: "VIRAL_LOAD", value: null, belowDetection: true, sampledOn: "2026-08-28" }],
  labSummary: { viralLoadStatus: "UNDETECTABLE", failureSuspected: false, nextViralLoadDueOn: "2027-08-28", viralLoadOverdue: false, cd4Status: null },
  infections: [], allergies: [{ allergyType: "MEDICATION", substance: "cotrimoxazole", severity: "SEVERE", status: "CONFIRMED" }],
  openAlerts: [], sideEffects: [], nextAppointment: { type: "FOLLOW_UP", scheduledAt: "2026-12-10T09:00:00.000Z" }, lastAppointment: null, otherIntakes: [],
});

describe("pseudonymisation des données envoyées à l'assistant", () => {
  it("donne une tranche d'âge, jamais l'âge ni la date de naissance", () => {
    assert.equal(ageBand("1990-05-12", TODAY), "35-44 ans");
    assert.equal(ageBand("2008-12-01", TODAY), "15-24 ans");
    assert.equal(ageBand("2020-01-01", TODAY), "5-14 ans");
    assert.equal(ageBand("1950-01-01", TODAY), "65 ans et plus");
    assert.equal(ageBand(null, TODAY), null);
  });

  it("remplace les dates par des durées relatives", () => {
    assert.equal(relativeDate("2026-11-28", TODAY), "aujourd'hui");
    assert.equal(relativeDate("2026-11-25", TODAY), "il y a 3 jours");
    assert.equal(relativeDate("2026-08-28", TODAY), "il y a 3 mois");
    assert.equal(relativeDate("2026-12-10T09:00:00.000Z", TODAY), "dans 12 jours");
  });

  it("ne transmet aucune donnée identifiante, même présente dans les faits lus", () => {
    const withIdentity = { ...facts(), name: "Marie Ndong", phone: "+241 07 12 34 56", code: "MT-000042", fileNumber: "LBV-2024-17", email: "marie@example.com" } as SummaryFacts;
    const payload = JSON.stringify(buildSummaryContext(withIdentity, TODAY));
    for (const forbidden of ["Marie", "Ndong", "07 12 34 56", "MT-000042", "LBV-2024", "example.com", "1990-05-12", "2026-", "2024-"]) {
      assert.ok(!payload.includes(forbidden), `« ${forbidden} » ne doit pas être transmis`);
    }
    assert.match(payload, /35-44 ans/);
    assert.match(payload, /indétectable/);
    assert.match(payload, /chaque jour à 08:00/);
  });

  it("transmet les constats de sécurité sans identité", () => {
    const report: SafetyReport = {
      findings: [{ key: "i:1", kind: "INTERACTION", severity: "CONTRAINDICATED", withCurrentTreatment: true, medications: ["Rifampicine 300"], substances: ["rifampicine", "dolutégravir"], description: "Baisse des taux", recommendation: null, reviewStatus: "PENDING_REVIEW", source: { name: "Source", publisher: null, reference: "p. 12" }, requiresJustification: true }],
      requiresJustification: true, unknownMedicationIds: ["med-xyz"], medicationsWithoutIngredients: [], analysisComplete: true, disclaimer: "",
    };
    const context = buildSafetyContext(report, { dateOfBirth: "1990-05-12", gender: "M" }, TODAY);
    assert.equal(context.patient.trancheAge, "35-44 ans");
    assert.equal(context.constats[0]!.source, "Source — p. 12");
    assert.ok(!JSON.stringify(context).includes("med-xyz"));
  });
});

describe("garde-fou avant envoi", () => {
  it("détecte le nom, le code, le téléphone ou l'e-mail dans le texte à envoyer", () => {
    assert.deepEqual(identifierLeaks('{"note":"vu avec Mme NDONG"}', ["Marie Ndong"]), ["Marie Ndong"]);
    assert.deepEqual(identifierLeaks('{"x":"tel 07.12.34.56"}', ["07 12 34 56"]), ["07 12 34 56"]);
    assert.deepEqual(identifierLeaks('{"x":"MT-000042"}', ["MT-000042"]), ["MT-000042"]);
    assert.deepEqual(identifierLeaks('{"x":"José"}', ["jose"]), ["jose"]);
  });
  it("ne compare que les valeurs, pas les noms de champs", () => {
    const context = buildSummaryContext(facts(), TODAY);
    assert.deepEqual(identifierLeaks(jsonValues(context), ["Patient Test"]), []);
    assert.deepEqual(identifierLeaks(jsonValues({ patient: { note: "Mme Test" } }), ["Patient Test"]), ["Patient Test"]);
  });
  it("ne signale rien sur un texte propre, ni sur des chiffres voisins", () => {
    assert.deepEqual(identifierLeaks(JSON.stringify(buildSummaryContext(facts(), TODAY)), ["Marie Ndong", "MT-000042", "+241 07 12 34 56", "1990-05-12", "Libreville"]), []);
    assert.deepEqual(identifierLeaks('{"a":"0712","b":"3456"}', ["07 12 34 56"]), []);
  });
});

describe("réponse de l'assistant", () => {
  it("écarte les explications de constats inexistants ou en double", () => {
    const report = { findings: [{ key: "a" }, { key: "b" }] } as unknown as SafetyReport;
    const kept = keepKnownExplanations({ explanations: [
      { key: "a", explanation: "x", toCheck: [] }, { key: "z", explanation: "inventé", toCheck: [] }, { key: "a", explanation: "doublon", toCheck: [] },
    ] }, report);
    assert.deepEqual(kept.explanations.map((item) => item.explanation), ["x"]);
  });
});

describe("hébergement et fréquence", () => {
  it("n'accepte qu'un assistant local ou sur réseau privé", () => {
    for (const host of ["localhost", "127.0.0.1", "10.0.0.5", "192.168.1.20", "172.20.0.3", "ollama", "ia.internal", "[::1]"]) assert.ok(isPrivateHost(host), host);
    for (const host of ["api.openai.com", "8.8.8.8", "172.32.0.1", "generativelanguage.googleapis.com"]) assert.ok(!isPrivateHost(host), host);
  });
  it("limite le nombre de demandes par utilisateur", () => {
    const store = new Map<string, number[]>();
    const limit = { requests: 2, windowMs: 60_000 };
    assert.equal(takeRateSlot(store, "u", 0, limit), 0);
    assert.equal(takeRateSlot(store, "u", 1_000, limit), 0);
    assert.equal(takeRateSlot(store, "u", 2_000, limit), 58);
    assert.equal(takeRateSlot(store, "other", 2_000, limit), 0);
    assert.equal(takeRateSlot(store, "u", 61_000, limit), 0);
  });
});
