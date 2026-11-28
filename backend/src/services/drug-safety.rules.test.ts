import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { allergyMatches, buildSafetyReport, evaluateOverride, type InteractionRow, type MedInfo } from "./drug-safety.rules.js";

const paracetamol = { id: "ing-para", name: "paracetamol", synonyms: ["acetaminophene"] };
const warfarine = { id: "ing-warf", name: "warfarine", synonyms: [] };
const ibuprofene = { id: "ing-ibu", name: "ibuprofene", synonyms: [] };

const doliprane: MedInfo = { id: "med-doli", name: "Doliprane 500 mg", ingredients: [paracetamol] };
const efferalgan: MedInfo = { id: "med-effe", name: "Efferalgan 1 g", ingredients: [paracetamol] };
const coumadine: MedInfo = { id: "med-coum", name: "Coumadine 5 mg", ingredients: [warfarine] };
const advil: MedInfo = { id: "med-advil", name: "Advil 400 mg", ingredients: [ibuprofene] };
const sansPrincipe: MedInfo = { id: "med-x", name: "Produit X", ingredients: [] };

const interaction = (overrides: Partial<InteractionRow> = {}): InteractionRow => ({
  id: "int-1", ingredientAId: "ing-ibu", ingredientBId: "ing-warf", severity: "NOT_RECOMMENDED",
  description: "Majoration du risque hémorragique.", clinicalConsequence: null, recommendation: "Éviter l'association.",
  status: "PENDING_REVIEW", source: { name: "Thésaurus", publisher: "ANSM", reference: null }, ...overrides,
});

const report = (overrides: Partial<Parameters<typeof buildSafetyReport>[0]>) => buildSafetyReport({
  prescribed: [], current: [], unknownMedicationIds: [], interactions: [], allergies: [], contraindications: [], ...overrides,
});

describe("interactions", () => {
  it("signale une interaction déconseillée dans la nouvelle ordonnance et exige une justification", () => {
    const result = report({ prescribed: [advil, coumadine], interactions: [interaction()] });
    assert.equal(result.findings.length, 1);
    const [finding] = result.findings;
    assert.equal(finding!.kind, "INTERACTION");
    assert.equal(finding!.withCurrentTreatment, false);
    assert.equal(finding!.reviewStatus, "PENDING_REVIEW");
    assert.deepEqual(finding!.medications, ["Advil 400 mg", "Coumadine 5 mg"]);
    assert.equal(result.requiresJustification, true);
  });

  it("trouve l'interaction quel que soit l'ordre des substances dans la base", () => {
    const result = report({ prescribed: [advil, coumadine], interactions: [interaction({ ingredientAId: "ing-warf", ingredientBId: "ing-ibu" })] });
    assert.equal(result.findings.length, 1);
  });

  it("signale une interaction avec un traitement déjà en cours du patient", () => {
    const result = report({ prescribed: [advil], current: [coumadine], interactions: [interaction()] });
    assert.equal(result.findings[0]!.withCurrentTreatment, true);
  });

  it("n'exige pas de justification pour une simple précaution", () => {
    const result = report({ prescribed: [advil, coumadine], interactions: [interaction({ severity: "PRECAUTION" })] });
    assert.equal(result.findings.length, 1);
    assert.equal(result.requiresJustification, false);
  });
});

describe("doublons", () => {
  it("signale deux médicaments contenant la même substance (risque de surdosage)", () => {
    const result = report({ prescribed: [doliprane, efferalgan] });
    assert.equal(result.findings[0]!.kind, "DUPLICATE");
    assert.deepEqual(result.findings[0]!.substances, ["paracetamol"]);
    assert.equal(result.requiresJustification, true);
  });

  it("signale un médicament déjà prescrit dans un traitement en cours", () => {
    const result = report({ prescribed: [doliprane], current: [doliprane] });
    assert.equal(result.findings[0]!.kind, "DUPLICATE");
    assert.equal(result.findings[0]!.withCurrentTreatment, true);
  });

  it("ne produit qu'une alerte quand le même médicament est saisi deux fois", () => {
    const result = report({ prescribed: [doliprane, doliprane] });
    assert.equal(result.findings.length, 1);
  });
});

describe("allergies", () => {
  it("rapproche une allergie saisie librement d'un synonyme, sans tenir compte des accents ni de la casse", () => {
    const result = report({ prescribed: [doliprane], allergies: [{ id: "al-1", substance: "Acétaminophène", allergyType: "MEDICATION", status: "SUSPECTED" }] });
    assert.equal(result.findings[0]!.kind, "ALLERGY");
    assert.equal(result.requiresJustification, true);
  });

  it("ignore une allergie écartée par le médecin", () => {
    const result = report({ prescribed: [doliprane], allergies: [{ id: "al-1", substance: "paracetamol", allergyType: "MEDICATION", status: "REFUTED" }] });
    assert.equal(result.findings.length, 0);
  });

  it("ne confronte pas une allergie alimentaire aux médicaments", () => {
    const result = report({ prescribed: [doliprane], allergies: [{ id: "al-1", substance: "paracetamol", allergyType: "FOOD", status: "CONFIRMED" }] });
    assert.equal(result.findings.length, 0);
  });

  it("n'établit pas de correspondance sur des fragments trop courts", () => {
    assert.equal(allergyMatches("par", "paracetamol"), false);
    assert.equal(allergyMatches("paracétamol", "Paracetamol"), true);
  });
});

describe("rapport", () => {
  it("affiche les contre-indications documentées pour vérification, sans bloquer", () => {
    const result = report({ prescribed: [advil], contraindications: [{ id: "ci-1", medicationId: null, ingredientId: "ing-ibu", category: "Grossesse", description: "À partir du 6e mois.", status: "PENDING_REVIEW", source: null }] });
    assert.equal(result.findings[0]!.kind, "CONTRAINDICATION");
    assert.equal(result.requiresJustification, false);
  });

  it("signale une analyse incomplète si un médicament n'a pas de principe actif renseigné", () => {
    const result = report({ prescribed: [sansPrincipe] });
    assert.equal(result.analysisComplete, false);
    assert.deepEqual(result.medicationsWithoutIngredients, ["Produit X"]);
  });

  it("classe les alertes de la plus grave à la moins grave", () => {
    const result = report({
      prescribed: [advil, coumadine, doliprane, efferalgan],
      interactions: [interaction({ severity: "CONSIDER" })],
      allergies: [{ id: "al-1", substance: "warfarine", allergyType: "MEDICATION", status: "CONFIRMED" }],
    });
    assert.deepEqual(result.findings.map((finding) => finding.kind), ["ALLERGY", "DUPLICATE", "INTERACTION"]);
  });
});

describe("dérogation du médecin", () => {
  const blocking = report({ prescribed: [advil, coumadine], interactions: [interaction()] });
  const key = blocking.findings[0]!.key;

  it("refuse l'enregistrement sans justification", () => {
    const decision = evaluateOverride(blocking);
    assert.equal(decision.ok, false);
    if (!decision.ok) assert.deepEqual(decision.missingKeys, [key]);
  });

  it("refuse si une alerte bloquante n'a pas été acquittée", () => {
    assert.equal(evaluateOverride(blocking, { justification: "Bénéfice supérieur au risque, INR surveillé.", acknowledgedKeys: [] }).ok, false);
  });

  it("accepte et retient la justification quand toutes les alertes sont acquittées", () => {
    const decision = evaluateOverride(blocking, { justification: "Bénéfice supérieur au risque, INR surveillé.", acknowledgedKeys: [key] });
    assert.equal(decision.ok, true);
    if (decision.ok) assert.equal(decision.overrideToRecord?.findings.length, 1);
  });

  it("n'enregistre rien quand il n'y a aucune alerte bloquante", () => {
    const decision = evaluateOverride(report({ prescribed: [doliprane] }));
    assert.deepEqual(decision, { ok: true, overrideToRecord: null });
  });
});
