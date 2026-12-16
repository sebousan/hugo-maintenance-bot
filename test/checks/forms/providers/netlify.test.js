import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { netlify, readFormTags } from "../../../../src/checks/forms/providers/netlify.js";

const site = { name: "jeantet", website: { url: "https://www.example.com/" } };
const html = {
  "https://www.example.com/contact/": '<form name="contact" method="post"><input type="hidden" name="form-name" value="contact"></form>',
  "https://www.example.com/devis/": "<form name=quote method=post data-netlify=true></form><form name=other></form>",
};
const fetchImpl = async (url) => ({ ok: true, status: 200, text: async () => html[url] ?? "<p>no form</p>" });
const forms = [
  { page: "/contact/", name: "contact", key: "contact" },
  { page: "/devis/", name: "quote", key: "quote" },
  { page: "/devis/", name: "", key: "#1" },
  { page: "/new/", name: "fresh", key: "fresh" },
];

describe("providers/netlify", () => {
  it("matches the forms with the Netlify attribute", () => {
    assert.equal(netlify.match({ netlify: true }), true);
    assert.equal(netlify.match({ netlify: false }), false);
    assert.equal(netlify.checkEndpoint, false);
  });

  it("requires a name", () => {
    assert.deepEqual(netlify.requirements({ name: "" }), ["no name attribute: Netlify needs one"]);
    assert.deepEqual(netlify.requirements({ name: "contact" }), []);
  });

  it("reads the form tags, quoted or not, with or without the Netlify attribute", () => {
    assert.deepEqual(readFormTags("<form name=a data-netlify=true><form name=\"b\"><form netlify name='c'><form name=d data-netlify-honeypot=x>"), [
      { name: "a", netlify: true },
      { name: "b", netlify: false },
      { name: "c", netlify: true },
      { name: "d", netlify: false },
    ]);
  });

  it("tells processed, not processed and not deployed forms apart, reading each page once with a plain GET", async () => {
    const calls = [];
    const findings = await netlify.audit(forms, site, {
      fetchImpl: async (url, options) => {
        calls.push(url);
        assert.equal(options?.method, undefined);
        return fetchImpl(url);
      },
    });
    assert.deepEqual(calls, ["https://www.example.com/contact/", "https://www.example.com/devis/", "https://www.example.com/new/"]);
    assert.deepEqual(findings.map((f) => `${f.form.key}:${f.ok}`), ["contact:true", "quote:false", "fresh:null"]);
  });

  it("does not alert when the live page cannot be read", async () => {
    const findings = await netlify.audit(forms, site, { fetchImpl: async () => ({ ok: false, status: 503 }) });
    assert.ok(findings.every((f) => f.ok === null && /HTTP 503/.test(f.text)));
  });

  describe("registration, with the Netlify API", () => {
    const named = [{ page: "/contact/", name: "contact", key: "contact", fields: ["email:email*", "form-name:hidden", "send:submit"] }];
    const live = '<form name="contact" method="post"></form>';
    const projects = [
      { id: "other-id", custom_domain: "other.fr", url: "http://other.netlify.app" },
      { id: "site-id", custom_domain: "example.com", domain_aliases: ["www.example.com"], url: "http://example.netlify.app" },
    ];
    const api = (registered, calls = []) => async (url, options) => {
      calls.push({ url, auth: options?.headers?.Authorization, method: options?.method });
      if (url.startsWith("https://www.example.com/")) return { ok: true, status: 200, text: async () => live };
      if (url.includes("/sites?")) return { ok: true, status: 200, json: async () => projects };
      if (url.endsWith("/sites/site-id/forms")) return { ok: true, status: 200, json: async () => registered };
      return { ok: false, status: 404 };
    };

    it("is skipped without token", async () => {
      const calls = [];
      const findings = await netlify.audit(named, site, { fetchImpl: api([], calls), env: {} });
      assert.deepEqual(findings.map((f) => f.text), ["processed by Netlify in production"]);
      assert.equal(calls.length, 1); // the live page only
    });

    it("uses the token of the site first, finds the project from website.url, with GET requests only", async () => {
      const calls = [];
      const env = { NETLIFY_AUTH_TOKEN: "shared", NETLIFY_AUTH_TOKEN_JEANTET: "client" };
      const findings = await netlify.audit(named, site, { fetchImpl: api([{ name: "contact", fields: [{ name: "email" }] }], calls), env });
      assert.deepEqual(findings.map((f) => `${f.ok} ${f.text}`), ["true processed by Netlify in production", "true registered in Netlify, same fields"]);
      assert.ok(calls.slice(1).every((call) => call.auth === "Bearer client" && call.method === undefined));
      assert.ok(calls.some((call) => call.url.endsWith("/sites/site-id/forms")));
    });

    it("alerts for a form Netlify did not register, and lists the fields it does not know", async () => {
      const env = { NETLIFY_AUTH_TOKEN: "shared" };
      const missing = await netlify.audit(named, site, { fetchImpl: api([]), env });
      assert.deepEqual(missing.slice(1).map((f) => `${f.ok} ${f.text}`), ["false not registered in Netlify (form detection disabled?)"]);
      const fields = await netlify.audit(named, site, { fetchImpl: api([{ name: "contact", fields: [] }]), env });
      assert.deepEqual(fields.slice(1).map((f) => `${f.ok} ${f.text}`), ["null fields not in Netlify's registration: email"]);
    });

    it("uses netlify.siteId when given, and alerts when the token is refused", async () => {
      const calls = [];
      const env = { NETLIFY_AUTH_TOKEN: "shared" };
      await netlify.audit(named, { ...site, netlify: { siteId: "site-id" } }, { fetchImpl: api([{ name: "contact", fields: [{ name: "email" }] }], calls), env });
      assert.ok(!calls.some((call) => call.url.includes("/sites?")));
      const refused = await netlify.audit(named, site, { fetchImpl: async (url) => (url.startsWith("https://www.") ? { ok: true, status: 200, text: async () => live } : { ok: false, status: 401 }), env });
      assert.deepEqual(refused.slice(1).map((f) => `${f.ok} ${f.text}`), ["false NETLIFY_AUTH_TOKEN refused (HTTP 401)"]);
    });

    it("alerts when no project of the token matches the site", async () => {
      const findings = await netlify.audit(named, { ...site, website: { url: "https://unknown.fr/" } }, {
        fetchImpl: async (url) => (url.startsWith("https://unknown.fr/") ? { ok: true, status: 200, text: async () => live } : { ok: true, status: 200, json: async () => projects }),
        env: { NETLIFY_AUTH_TOKEN: "shared" },
      });
      assert.deepEqual(findings.slice(1).map((f) => f.ok), [false]);
      assert.match(findings[1].text, /no Netlify project for https:\/\/unknown\.fr\/ with NETLIFY_AUTH_TOKEN/);
    });
  });
});
