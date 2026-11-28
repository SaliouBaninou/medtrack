import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { importPairKey, mapImportRows, parseCsv, parseSeverity, reviewRefusal } from "./drug-knowledge.rules.js";
import { buildSafetyReport, criteriaApply } from "./drug-safety.rules.js";

const referent = { userId: "u-ref", isSuperadmin: false, isReferent: true };

describe("double contrôle de la base documentaire", () => {
  it("interdit de valider sa propre saisie ou modification", () => {
    assert.match(reviewRefusal(referent, { createdByUserId: "u-ref", updatedByUserId: null }, "VALIDATED")!, /Double contrôle/);
    assert.match(reviewRefusal(referent, { createdByUserId: "other", updatedByUserId: "u-ref" }, "VALIDATED")!, /Double contrôle/);
  });
  it("permet de valider l'entrée d'un autre, et de rejeter la sienne", () => {
    assert.equal(reviewRefusal(referent, { createdByUserId: "other", updatedByUserId: null }, "VALIDATED"), null);
    assert.equal(reviewRefusal(referent, { createdByUserId: "u-ref", updatedByUserId: null }, "REJECTED"), null);
  });
  it("refuse les non-référents", () => {
    assert.match(reviewRefusal({ userId: "x", isSuperadmin: false, isReferent: false }, { createdByUserId: null, updatedByUserId: null }, "VALIDATED")!, /référents/);
  });
});

describe("import CSV", () => {
  const lookup = {
    substances: new Map([["rifampicine", "rif"], ["efavirenz", "efv"], ["dolutegravir", "dtg"]]),
    classes: new Map([["ip boostes", "pi"], ["arv", "arv"]]),
    existing: new Set([importPairKey("dtg", "rif", null)]),
  };
  it("lit le séparateur « ; », les guillemets et les libellés français", () => {
    const csv = 'Substance A;Substance B;Classe B;Gravité;Type;Description\nRifampicine;;IP boostés;Contre-indiquée;Métabolisme;"Baisse ""importante"" ; des taux"\nEfavirenz;Rifampicine;;Précaution;;Ajuster la dose';
    const parsed = parseCsv(csv);
    assert.deepEqual(parsed.header.slice(0, 4), ["substance_a", "substance_b", "classe_b", "gravite"]);
    const result = mapImportRows(parsed, lookup);
    assert.equal(result.errors.length, 0);
    assert.equal(result.valid[0]!.classBId, "pi");
    assert.equal(result.valid[0]!.severity, "CONTRAINDICATED");
    assert.equal(result.valid[0]!.interactionType, "METABOLISM");
    assert.equal(result.valid[0]!.description, 'Baisse "importante" ; des taux');
    assert.equal(result.valid[1]!.interactionType, "OTHER");
  });
  it("signale les erreurs avec le numéro de ligne et ignore les doublons", () => {
    const csv = "substance_a,substance_b,classe_b,gravite,description\nInconnue,Rifampicine,,CONTRAINDICATED,x\nDolutegravir,Rifampicine,,PRECAUTION,déjà en base\nEfavirenz,,,PRECAUTION,sans cible\nEfavirenz,Dolutegravir,,grave,x";
    const result = mapImportRows(parseCsv(csv), lookup);
    assert.deepEqual(result.errors.map((error) => error.line), [2, 4, 5]);
    assert.match(result.errors[0]!.message, /inconnue/);
    assert.match(result.errors[2]!.message, /gravité/);
    assert.deepEqual(result.duplicates, [3]);
  });
  it("refuse un fichier sans les colonnes obligatoires", () => {
    assert.match(mapImportRows(parseCsv("a;b\n1;2"), lookup).errors[0]!.message, /obligatoires/);
  });
  it("reconnaît les gravités", () => {
    assert.equal(parseSeverity("Association déconseillée"), "NOT_RECOMMENDED");
    assert.equal(parseSeverity("bof"), null);
  });
});

describe("moteur : classes, contre-indications du patient, précautions", () => {
  const rif = { id: "m-rif", name: "Rifampicine 300", ingredients: [{ id: "rif", name: "rifampicine", synonyms: [] }], classIds: ["anti-tb"] };
  const lpv = { id: "m-lpv", name: "Lopinavir/r", ingredients: [{ id: "lpv", name: "lopinavir", synonyms: [] }], classIds: ["pi"] };
  const base = { unknownMedicationIds: [], allergies: [], contraindications: [] };
  it("détecte une interaction substance × classe, dans les deux sens", () => {
    const interactions = [{ id: "i1", ingredientAId: "rif", ingredientBId: null, classBId: "pi", classBName: "IP boostés", severity: "CONTRAINDICATED", description: "Baisse des taux", clinicalConsequence: null, recommendation: null, status: "VALIDATED", source: null }];
    const forward = buildSafetyReport({ ...base, prescribed: [rif], current: [lpv], interactions });
    const backward = buildSafetyReport({ ...base, prescribed: [lpv], current: [rif], interactions });
    assert.equal(forward.findings[0]!.kind, "INTERACTION");
    assert.ok(forward.findings[0]!.requiresJustification);
    assert.equal(backward.findings[0]!.key, forward.findings[0]!.key);
  });
  it("une contre-indication dont les critères s'appliquent exige une justification", () => {
    const contraindications = [{ id: "c1", medicationId: "m-rif", ingredientId: null, category: "Âge", description: "Non étudié chez l'enfant", status: "VALIDATED", source: null, criteria: { maxAge: 11 } }];
    const child = buildSafetyReport({ ...base, prescribed: [rif], current: [], interactions: [], contraindications, patient: { age: 8, sex: "F", activeTuberculosis: false } });
    const adult = buildSafetyReport({ ...base, prescribed: [rif], current: [], interactions: [], contraindications, patient: { age: 30, sex: "F", activeTuberculosis: false } });
    assert.ok(child.findings[0]!.requiresJustification && child.findings[0]!.severity === "CONTRAINDICATED");
    assert.ok(!adult.findings[0]!.requiresJustification && adult.findings[0]!.severity === "CHECK");
  });
  it("un critère sur une donnée inconnue n'est pas rempli", () => {
    assert.equal(criteriaApply({ minAge: 65 }, { age: null, sex: null, activeTuberculosis: false }), false);
    assert.equal(criteriaApply({ sex: "F", activeTuberculosis: true }, { age: 30, sex: "F", activeTuberculosis: true }), true);
    assert.equal(criteriaApply({}, { age: 30, sex: "F", activeTuberculosis: true }), false);
  });
  it("affiche les précautions sans bloquer", () => {
    const report = buildSafetyReport({ ...base, prescribed: [rif], current: [], interactions: [], precautions: [{ id: "p1", medicationId: null, ingredientId: "rif", category: "Coloration", description: "Urines orangées", status: "VALIDATED", source: null }] });
    assert.equal(report.findings[0]!.kind, "PRECAUTION");
    assert.equal(report.requiresJustification, false);
  });
});
