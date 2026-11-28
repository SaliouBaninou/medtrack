import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { interactionAlertSeverity, intakeIdsOf, intakeKey, matchSubstance, planInteractionAlert } from "./other-intake.rules.js";

const ID_A = "11111111-1111-4111-8111-111111111111";
const ID_B = "22222222-2222-4222-8222-222222222222";
const finding = (key: string, severity = "PRECAUTION", requiresJustification = false) => ({
  key, kind: "INTERACTION" as const, severity, requiresJustification, medications: ["Millepertuis (plante, déclaré)", "Dolutégravir"],
  description: "Baisse possible de l'efficacité.", recommendation: null,
});

describe("prises déclarées", () => {
  it("retrouve les prises concernées dans la clé d'une alerte", () => {
    assert.deepEqual(intakeIdsOf(`INTERACTION:x:${intakeKey(ID_A)}|med-1`), [ID_A]);
    assert.deepEqual(intakeIdsOf(`DUPLICATE:${intakeKey(ID_A)}|${intakeKey(ID_B)}:ing`), [ID_A, ID_B]);
    assert.deepEqual(intakeIdsOf("INTERACTION:x:med-1|med-2"), []);
  });

  it("rapproche un nom libre d'une substance par son nom ou un synonyme, sans accents ni casse", () => {
    const candidates = [{ id: "a", name: "alcool (ethanol)", synonyms: ["vin de palme", "Bière"] }, { id: "k", name: "kinkeliba", synonyms: [] }];
    assert.equal(matchSubstance("  Biere ", candidates)?.id, "a");
    assert.equal(matchSubstance("Kinkéliba", candidates)?.id, "k");
    assert.equal(matchSubstance("vin", candidates), null);
    assert.equal(matchSubstance("", candidates), null);
  });

  it("gradue l'alerte selon la plus grave des interactions", () => {
    assert.equal(interactionAlertSeverity([finding("a", "CONSIDER")]), "LOW");
    assert.equal(interactionAlertSeverity([finding("a", "CONSIDER"), finding("b", "PRECAUTION")]), "MEDIUM");
    assert.equal(interactionAlertSeverity([finding("a", "CONTRAINDICATED", true)]), "HIGH");
  });
});

describe("planInteractionAlert", () => {
  const none = new Set<string>();

  it("ne crée rien sans interaction, crée une alerte sinon", () => {
    assert.deepEqual(planInteractionAlert({ findings: [], active: null, reviewedKeys: none }), { action: "NONE" });
    const plan = planInteractionAlert({ findings: [finding("a", "CONTRAINDICATED", true)], active: null, reviewedKeys: none });
    assert.equal(plan.action, "CREATE");
    if (plan.action === "CREATE") {
      assert.equal(plan.alert.severity, "HIGH");
      assert.deepEqual(plan.alert.data.keys, ["a"]);
      assert.match(plan.alert.title, /Millepertuis/);
    }
  });

  it("ne relance pas une interaction déjà examinée par le médecin", () => {
    assert.deepEqual(planInteractionAlert({ findings: [finding("a")], active: null, reviewedKeys: new Set(["a"]) }), { action: "NONE" });
    const plan = planInteractionAlert({ findings: [finding("a"), finding("b")], active: null, reviewedKeys: new Set(["a"]) });
    assert.equal(plan.action, "CREATE");
    if (plan.action === "CREATE") assert.deepEqual(plan.alert.data.keys, ["b"]);
  });

  it("ne touche pas une alerte inchangée et la lève quand l'interaction disparaît", () => {
    const active = { id: "al", status: "OPEN" as const, keys: ["a"] };
    assert.deepEqual(planInteractionAlert({ findings: [finding("a")], active, reviewedKeys: none }), { action: "NONE" });
    assert.equal(planInteractionAlert({ findings: [], active, reviewedKeys: none }).action, "RESOLVE");
  });

  it("met à jour l'alerte et la rouvre si une interaction nouvelle s'ajoute après prise en charge", () => {
    const plan = planInteractionAlert({ findings: [finding("a"), finding("b")], active: { id: "al", status: "ACKNOWLEDGED", keys: ["a"] }, reviewedKeys: none });
    assert.equal(plan.action, "UPDATE");
    if (plan.action === "UPDATE") {
      assert.equal(plan.reopen, true);
      assert.deepEqual(plan.alert.data.keys, ["a", "b"]);
    }
    const shrink = planInteractionAlert({ findings: [finding("a")], active: { id: "al", status: "ACKNOWLEDGED", keys: ["a", "b"] }, reviewedKeys: none });
    assert.equal(shrink.action, "UPDATE");
    if (shrink.action === "UPDATE") assert.equal(shrink.reopen, false);
  });
});
