import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { auditForms, collectForms } from "../../../src/checks/forms/audit.js";
import { forms } from "../../../src/checks/forms/index.js";

const form = (fields, extra = {}) => ({ key: "contact", name: "contact", action: "", method: "post", netlify: true, fields, ...extra });
const site = { website: { url: "https://www.example.com/" } };

describe("checks/forms: compare", () => {
  it("finds nothing when the form is unchanged", () => {
    assert.deepEqual(forms.compare([form(["email:email*"])], [form(["email:email*"])]), []);
  });

  it("flags removed and added fields", () => {
    const [problem] = forms.compare([form(["EMAIL:email*", "locale:hidden"])], [form(["EMAIL:email*", "email:email"])]);
    assert.match(problem.detail, /fields removed: locale:hidden/);
    assert.match(problem.detail, /fields added: email:email/);
  });

  it("flags a changed action and a lost Netlify attribute", () => {
    const [problem] = forms.compare([form([])], [form([], { action: "/thanks/", netlify: false })]);
    assert.match(problem.detail, /action:  → \/thanks\//);
    assert.match(problem.detail, /netlify: true → false/);
  });

  it("flags a form that disappeared", () => {
    assert.match(forms.compare([form([])], [])[0].detail, /missing/);
  });
});

describe("checks/forms: audit", () => {
  const probe = {
    "/": {
      mobile: { forms: [{ key: "newsletter", name: "newsletter", action: "https://abc.sibforms.com/serve/XYZ", netlify: false, fields: ["EMAIL:email*"] }] },
      laptop: { forms: [{ key: "newsletter", name: "newsletter", action: "https://abc.sibforms.com/serve/XYZ", netlify: false, fields: ["EMAIL:email*"] }] },
    },
    "/contact/": {
      mobile: {
        forms: [
          { key: "api", name: "api", action: "/.netlify/functions/subscribe", netlify: false, fields: [] },
          { key: "other", name: "other", action: "https://forms.example.org/f/1", netlify: false, fields: [] },
        ],
      },
    },
  };

  it("lists each form once, whatever the number of devices", () => {
    assert.deepEqual(collectForms(probe, site.website.url).map((f) => `${f.page} ${f.key}`), ["/ newsletter", "/contact/ api", "/contact/ other"]);
  });

  it("matches the provider, checks its requirements and its endpoint, with HEAD requests only", async () => {
    const calls = [];
    const fetchImpl = async (url, options) => {
      calls.push({ url, ...options });
      return { status: 405 };
    };
    const { forms: found, findings } = await auditForms(probe, site, { providers: undefined, fetchImpl });
    assert.deepEqual(found.map((f) => `${f.key}:${f.provider}`), ["newsletter:Brevo", "api:other", "other:other"]);
    assert.ok(calls.every((call) => call.method === "HEAD" && call.body === undefined));
    assert.deepEqual(calls.map((call) => call.url), ["https://abc.sibforms.com/serve/XYZ", "https://forms.example.org/f/1"]);
    const of = (key) => findings.filter((f) => f.form === key).map((f) => `${f.ok} ${f.text}`);
    assert.deepEqual(of("newsletter"), ["false no hidden locale field", "false no email_address_check honeypot", "true endpoint answers (HTTP 405)"]);
    assert.deepEqual(of("api"), ["null endpoint of the site: not called (it would run it)"]);
  });

  it("plugs in any provider: match, requirements, own audit", async () => {
    const custom = {
      id: "custom",
      name: "Custom",
      checkEndpoint: false,
      match: (f) => f.key === "other",
      requirements: () => ["no token field"],
      audit: async (own) => own.map((f) => ({ form: f, ok: true, text: "custom audit done" })),
    };
    const { forms: found, findings } = await auditForms(probe, site, { providers: [custom], fetchImpl: async () => ({ status: 200 }) });
    assert.equal(found.find((f) => f.key === "other").provider, "Custom");
    assert.deepEqual(findings.filter((f) => f.form === "other").map((f) => f.text), ["no token field", "custom audit done"]);
    assert.equal(found.find((f) => f.key === "newsletter").provider, "other"); // Brevo not in this list
  });

  it("raises an alert for an endpoint that answers 404 or fails", async () => {
    const notFound = await auditForms(probe, site, { providers: [], fetchImpl: async () => ({ status: 404 }) });
    assert.ok(forms.alerts(notFound).includes('other form "newsletter" (/): endpoint answers HTTP 404'));
    const down = await auditForms(probe, site, {
      providers: [],
      fetchImpl: async () => {
        throw new Error("ENOTFOUND");
      },
    });
    assert.ok(forms.alerts(down).includes('other form "newsletter" (/): endpoint unreachable (ENOTFOUND)'));
  });

  it("reports one row per form, with its provider and its checks", async () => {
    const audit = await auditForms(probe, site, { fetchImpl: async () => ({ status: 200 }) });
    const lines = forms.reportAudit(audit);
    assert.ok(lines.includes("### Forms"));
    assert.ok(lines.some((line) => line.startsWith("| / | newsletter | Brevo |") && line.includes("⚠️ no hidden locale field")));
    assert.ok(lines.some((line) => line.startsWith("| /contact/ | api | other |") && line.includes("ℹ️")));
  });
});
