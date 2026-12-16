import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mailchimp } from "../../../../src/checks/forms/providers/mailchimp.js";

const ctx = { pageUrl: "https://www.example.com/" };
const action = "//example.us1.list-manage.com/subscribe/post?u=329a4665&id=1ab3dc8109";

describe("providers/mailchimp", () => {
  it("matches the forms posting to list-manage.com, protocol-relative included", () => {
    assert.equal(mailchimp.match({ action }, ctx), true);
    assert.equal(mailchimp.match({ action: "https://abc.sibforms.com/serve/XYZ" }, ctx), false);
  });

  it("finds nothing on a complete embedded form", () => {
    assert.deepEqual(mailchimp.requirements({ action, fields: ["EMAIL:email*", "b_329a4665_1ab3dc8109:text"] }, ctx), []);
  });

  it("requires u, id, EMAIL and the b_ honeypot", () => {
    assert.deepEqual(mailchimp.requirements({ action: "https://x.us1.list-manage.com/subscribe/post", fields: [] }, ctx), [
      "no u parameter (account) in the action",
      "no id parameter (audience) in the action",
      "no EMAIL field",
    ]);
    assert.deepEqual(mailchimp.requirements({ action, fields: ["EMAIL:email*"] }, ctx), ["no b_… honeypot field"]);
  });

  it("accepts u and id sent as hidden fields", () => {
    const form = { action: "https://x.us8.list-manage.com/subscribe/post", fields: ["u:hidden", "id:hidden", "EMAIL:email", "b_x_y:text"] };
    assert.deepEqual(mailchimp.requirements(form, ctx), []);
  });

  describe("audience, with the Mailchimp API", () => {
    const site = { name: "le52-avocats", website: { url: "https://www.example.com/" } };
    const forms = [
      { key: "a", action, pageUrl: ctx.pageUrl },
      { key: "b", action, pageUrl: ctx.pageUrl },
    ];

    it("is skipped without key", async () => {
      assert.deepEqual(await mailchimp.audit(forms, site, { env: {}, fetchImpl: async () => assert.fail("no call") }), []);
    });

    it("reads the audience once, on the data center of the key, with the key of the site", async () => {
      const calls = [];
      const fetchImpl = async (url, options) => {
        calls.push({ url, auth: options.headers.Authorization, method: options.method });
        return { ok: true, status: 200, json: async () => ({ id: "1ab3dc8109", name: "Newsletter" }) };
      };
      const env = { MAILCHIMP_API_KEY_LE52_AVOCATS: "abc123-us21", MAILCHIMP_API_KEY: "other-us1" };
      const findings = await mailchimp.audit(forms, site, { env, fetchImpl });
      assert.deepEqual(calls, [{ url: "https://us21.api.mailchimp.com/3.0/lists/1ab3dc8109?fields=id,name", auth: "Bearer abc123-us21", method: undefined }]);
      assert.deepEqual(findings.map((f) => `${f.ok} ${f.text}`), ['true audience "Newsletter" exists', 'true audience "Newsletter" exists']);
    });

    it("alerts for a missing audience, a refused key, a key without data center", async () => {
      const env = { MAILCHIMP_API_KEY: "abc123-us21" };
      const notFound = await mailchimp.audit(forms.slice(0, 1), site, { env, fetchImpl: async () => ({ ok: false, status: 404 }) });
      assert.deepEqual(notFound.map((f) => `${f.ok} ${f.text}`), ["false audience 1ab3dc8109 not found in Mailchimp"]);
      const refused = await mailchimp.audit(forms.slice(0, 1), site, { env, fetchImpl: async () => ({ ok: false, status: 401 }) });
      assert.deepEqual(refused.map((f) => `${f.ok} ${f.text}`), ["false MAILCHIMP_API_KEY refused (HTTP 401)"]);
      const noDc = await mailchimp.audit(forms.slice(0, 1), site, { env: { MAILCHIMP_API_KEY: "abc123" }, fetchImpl: async () => assert.fail("no call") });
      assert.equal(noDc[0].ok, false);
    });
  });
});
