import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CONSENT_VERSION, consentState, decideConsentChange, type ConsentRow } from "./consent.rules.js";

const at = (minutes: number) => new Date(Date.UTC(2026, 10, 17, 10, minutes));
const row = (type: ConsentRow["type"], action: ConsentRow["action"], minutes: number, textVersion = CONSENT_VERSION): ConsentRow =>
  ({ type, action, textVersion, createdAt: at(minutes) });

describe("consentState", () => {
  it("exige le consentement au suivi quand rien n'a été accepté", () => {
    const state = consentState([]);
    assert.equal(state.careRequired, true);
    assert.equal(state.care, null);
    assert.equal(state.research, null);
    assert.equal(state.aiAssist, null);
  });

  it("retient la dernière décision par type", () => {
    const state = consentState([row("RESEARCH", "GRANTED", 1), row("CARE", "GRANTED", 1), row("RESEARCH", "REVOKED", 5)]);
    assert.equal(state.careRequired, false);
    assert.equal(state.research?.granted, false);
    assert.deepEqual(state.research?.at, at(5));
  });

  it("redemande le suivi quand le texte accepté est d'une ancienne version", () => {
    const state = consentState([row("CARE", "GRANTED", 1, "2025-01-v0")]);
    assert.equal(state.outdated, true);
    assert.equal(state.careRequired, true);
  });
});

describe("decideConsentChange", () => {
  it("enregistre l'accord initial : suivi seul, ou suivi et études", () => {
    assert.deepEqual(decideConsentChange([], { CARE: true, RESEARCH: false }, CONSENT_VERSION), { ok: true, changes: [{ type: "CARE", action: "GRANTED" }] });
    assert.deepEqual(decideConsentChange([], { CARE: true, RESEARCH: true }, CONSENT_VERSION), {
      ok: true, changes: [{ type: "CARE", action: "GRANTED" }, { type: "RESEARCH", action: "GRANTED" }],
    });
  });

  it("refuse le retrait du suivi médical", () => {
    assert.deepEqual(decideConsentChange([row("CARE", "GRANTED", 1)], { CARE: false }, CONSENT_VERSION), { ok: false, code: "CARE_CONSENT_REQUIRED" });
  });

  it("refuse un accord donné sur un texte qui n'est plus le texte en vigueur", () => {
    assert.deepEqual(decideConsentChange([], { CARE: true }, "2025-01-v0"), { ok: false, code: "CONSENT_VERSION_OUTDATED" });
  });

  it("n'écrit rien quand l'état ne change pas", () => {
    const rows = [row("CARE", "GRANTED", 1), row("RESEARCH", "GRANTED", 2)];
    assert.deepEqual(decideConsentChange(rows, { CARE: true, RESEARCH: true }, CONSENT_VERSION), { ok: true, changes: [] });
    assert.deepEqual(decideConsentChange([row("CARE", "GRANTED", 1)], { RESEARCH: false }, CONSENT_VERSION), { ok: true, changes: [] });
  });

  it("retire puis accorde à nouveau le consentement aux études", () => {
    const granted = [row("CARE", "GRANTED", 1), row("RESEARCH", "GRANTED", 2)];
    assert.deepEqual(decideConsentChange(granted, { RESEARCH: false }, CONSENT_VERSION), { ok: true, changes: [{ type: "RESEARCH", action: "REVOKED" }] });
    const revoked = [...granted, row("RESEARCH", "REVOKED", 3)];
    assert.deepEqual(decideConsentChange(revoked, { RESEARCH: true }, CONSENT_VERSION), { ok: true, changes: [{ type: "RESEARCH", action: "GRANTED" }] });
  });

  it("enregistre et retire le consentement à l'assistant d'IA indépendamment des autres", () => {
    const base = [row("CARE", "GRANTED", 1)];
    assert.deepEqual(decideConsentChange(base, { AI_ASSIST: true }, CONSENT_VERSION), { ok: true, changes: [{ type: "AI_ASSIST", action: "GRANTED" }] });
    assert.deepEqual(decideConsentChange(base, { AI_ASSIST: false }, CONSENT_VERSION), { ok: true, changes: [] });
    const granted = [...base, row("AI_ASSIST", "GRANTED", 2)];
    assert.equal(consentState(granted).aiAssist?.granted, true);
    assert.deepEqual(decideConsentChange(granted, { AI_ASSIST: false }, CONSENT_VERSION), { ok: true, changes: [{ type: "AI_ASSIST", action: "REVOKED" }] });
  });

  it("ré-enregistre le suivi accepté sur une nouvelle version du texte", () => {
    assert.deepEqual(decideConsentChange([row("CARE", "GRANTED", 1, "2025-01-v0")], { CARE: true }, CONSENT_VERSION), {
      ok: true, changes: [{ type: "CARE", action: "GRANTED" }],
    });
  });
});
