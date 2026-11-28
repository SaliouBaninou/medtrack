import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ANONYMIZED_NAME, anonymizedPatientValues, anonymizedUserValues } from "./account-deletion.rules.js";

const now = new Date(Date.UTC(2026, 10, 17, 12));

describe("anonymisation du compte patient", () => {
  it("ne garde du profil que le sexe et l'année de naissance", () => {
    const values = anonymizedPatientValues({ dateOfBirth: "1987-06-23", gender: "Féminin" }, now);
    assert.equal(values.dateOfBirth, "1987-01-01");
    assert.equal(values.gender, "Féminin");
    for (const field of ["placeOfBirth", "residence", "phone", "situation", "profession"] as const) assert.equal(values[field], "—");
    assert.equal(values.anonymizedAt, now);
  });

  it("remplace l'identité du compte et le bloque", () => {
    const values = anonymizedUserValues("AbC123", now);
    assert.equal(values.name, ANONYMIZED_NAME);
    assert.equal(values.email, "anonymise-abc123@medtrack.invalid");
    assert.equal(values.image, null);
    assert.equal(values.banned, true);
    assert.equal(values.emailVerified, false);
  });

  it("produit une adresse unique par compte, qui libère l'adresse d'origine", () => {
    assert.notEqual(anonymizedUserValues("a", now).email, anonymizedUserValues("b", now).email);
    assert.ok(anonymizedUserValues("a", now).email.endsWith(".invalid"));
  });
});
