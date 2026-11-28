import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { appAccessStatus, isPlaceholderEmail, placeholderEmail } from "./patient-registration.rules.js";

describe("patient enregistré par le médecin", () => {
  it("crée une adresse technique reconnaissable et non routable", () => {
    const email = placeholderEmail("abc");
    assert.ok(email.endsWith(".invalid"));
    assert.ok(isPlaceholderEmail(email));
    assert.ok(isPlaceholderEmail(email.toUpperCase()));
    assert.equal(isPlaceholderEmail("awa@exemple.org"), false);
    assert.equal(isPlaceholderEmail(null), false);
  });

  it("déduit l'état de l'accès à l'application", () => {
    assert.equal(appAccessStatus("awa@exemple.org", true), "ACTIVE");
    assert.equal(appAccessStatus("awa@exemple.org", false), "INVITED");
    assert.equal(appAccessStatus(placeholderEmail("x"), false), "NO_EMAIL");
  });
});
