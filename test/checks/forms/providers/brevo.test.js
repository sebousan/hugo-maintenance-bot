import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { brevo } from "../../../../src/checks/forms/providers/brevo.js";

const ctx = { pageUrl: "https://www.example.com/" };
const form = (fields, action = "https://abc.sibforms.com/serve/XYZ") => ({ action, fields });

describe("providers/brevo", () => {
  it("matches the forms posting to sibforms.com", () => {
    assert.equal(brevo.match(form([]), ctx), true);
    assert.equal(brevo.match(form([], "https://abc.list-manage.com/subscribe/post"), ctx), false);
    assert.equal(brevo.match(form([], ""), ctx), false);
  });

  it("requires EMAIL, locale and the email_address_check honeypot", () => {
    assert.deepEqual(brevo.requirements(form(["EMAIL:email*", "locale:hidden", "email_address_check:text"])), []);
    assert.deepEqual(brevo.requirements(form(["email:email*"])), [
      "no EMAIL field (Brevo attributes are upper case)",
      "no hidden locale field",
      "no email_address_check honeypot",
    ]);
  });
});
