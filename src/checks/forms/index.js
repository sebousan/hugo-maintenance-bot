// checks/forms/index.js — forms read before and after the update (never filled, never sent),
// then checked against their provider (see providers/index.js)
import { auditForms } from "./audit.js";

const ICONS = { true: "✅", false: "⚠️", null: "ℹ️" };

/** @type {import("../index.js").Check} */
export const forms = {
  id: "forms",
  label: "form",
  onePerPage: true,

  probe(page) {
    return page.$$eval("form", (nodes) =>
      nodes.map((form, index) => {
        const fields = new Set();
        for (const element of form.elements) {
          if (!element.name) continue;
          fields.add(`${element.name}:${element.type || element.tagName.toLowerCase()}${element.required ? "*" : ""}`);
        }
        const name = form.getAttribute("name") || form.id || "";
        return {
          key: name || form.getAttribute("action") || `#${index}`,
          name,
          action: form.getAttribute("action") || "",
          method: (form.getAttribute("method") || "get").toLowerCase(),
          netlify: form.hasAttribute("data-netlify") || form.hasAttribute("netlify"),
          fields: [...fields].sort(),
        };
      })
    );
  },

  /** A form that disappeared, or whose action, method or fields changed, may no longer reach its provider */
  compare(before = [], after = []) {
    const problems = [];
    const afterByKey = new Map(after.map((form) => [form.key, form]));

    for (const form of before) {
      const next = afterByKey.get(form.key);
      if (!next) {
        problems.push({ key: form.key, detail: "missing after the update" });
        continue;
      }
      const changes = [];
      for (const attribute of ["action", "method", "netlify"]) {
        if (form[attribute] !== next[attribute]) changes.push(`${attribute}: ${form[attribute]} → ${next[attribute]}`);
      }
      const removed = form.fields.filter((field) => !next.fields.includes(field));
      const added = next.fields.filter((field) => !form.fields.includes(field));
      if (removed.length) changes.push(`fields removed: ${removed.join(", ")}`);
      if (added.length) changes.push(`fields added: ${added.join(", ")}`);
      if (changes.length) problems.push({ key: form.key, detail: changes.join("; ") });
    }
    return problems;
  },

  audit: (probe, site, options) => auditForms(probe, site, options),

  reportAudit({ forms: found = [], findings = [] } = {}) {
    if (found.length === 0) return [];
    const cell = (value) => String(value).replaceAll("|", "\\|");
    const rows = found.map(({ page, key, provider }) => {
      const notes = findings.filter((f) => f.page === page && f.form === key).map((f) => `${ICONS[f.ok]} ${f.text}`);
      return `| ${[page, key, provider, notes.join("<br>") || "—"].map(cell).join(" | ")} |`;
    });
    return ["### Forms", "", "Checked against their provider, without sending anything.", "", "| Page | Form | Provider | Checks |", "| --- | --- | --- | --- |", ...rows];
  },

  alerts({ findings = [] } = {}) {
    return findings.filter((f) => f.ok === false).map((f) => `${f.provider} form "${f.form}" (${f.page}): ${f.text}`);
  },
};
