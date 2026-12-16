// checks/forms/providers/mailchimp.js — Mailchimp embedded signup forms
import { logger } from "../../../utils/logger.js";
import { siteSecret } from "../../../utils/secrets.js";
import { actionUrl, getJson, hasField, isAuthError } from "./helpers.js";

/**
 * Checks with the Mailchimp API that the audience of each form (id of its action) exists.
 * Skipped without key: MAILCHIMP_API_KEY_<SITE>, or MAILCHIMP_API_KEY.
 * The key ends with its data center (…-us21), which sets the API host.
 * @returns {Promise<Array<{ form: Object, ok: boolean|null, text: string }>>}
 */
async function checkAudiences(forms, site, { env = process.env, ...options } = {}) {
  const secret = siteSecret("MAILCHIMP_API_KEY", site, env);
  if (!secret.value) {
    logger.info(`Mailchimp API not checked: no ${secret.names.join(" nor ")}`);
    return [];
  }
  const dc = secret.value.split("-").pop();
  if (!/^[a-z]{2}\d+$/.test(dc)) return forms.map((form) => ({ form, ok: false, text: `${secret.name} has no data center suffix (…-us21)` }));

  const audiences = new Map(); // one request per audience
  const findings = [];
  for (const form of forms) {
    const id = actionUrl(form, form.pageUrl)?.searchParams.get("id");
    if (!id) continue; // already reported by requirements
    if (!audiences.has(id)) {
      try {
        const url = `https://${dc}.api.mailchimp.com/3.0/lists/${encodeURIComponent(id)}?fields=id,name`;
        const { status, data } = await getJson(url, { ...options, token: secret.value });
        if (data) audiences.set(id, { ok: true, text: `audience "${data.name}" exists` });
        else if (status === 404) audiences.set(id, { ok: false, text: `audience ${id} not found in Mailchimp` });
        else if (isAuthError(status)) audiences.set(id, { ok: false, text: `${secret.name} refused (HTTP ${status})` });
        else audiences.set(id, { ok: null, text: `Mailchimp API error (HTTP ${status})` });
      } catch (err) {
        audiences.set(id, { ok: null, text: `Mailchimp API error (${err.message})` });
      }
    }
    findings.push({ form, ...audiences.get(id) });
  }
  return findings;
}

/** @type {import("./index.js").FormProvider} */
export const mailchimp = {
  id: "mailchimp",
  name: "Mailchimp",
  checkEndpoint: true,

  match: (form, { pageUrl }) => /(^|\.)list-manage\.com$/i.test(actionUrl(form, pageUrl)?.hostname ?? ""),

  requirements(form, { pageUrl }) {
    const url = actionUrl(form, pageUrl);
    const u = url?.searchParams.get("u") || (hasField(form, "u") ? "(field)" : "");
    const id = url?.searchParams.get("id") || (hasField(form, "id") ? "(field)" : "");
    const missing = [];
    if (!u) missing.push("no u parameter (account) in the action");
    if (!id) missing.push("no id parameter (audience) in the action");
    if (!hasField(form, "EMAIL")) missing.push("no EMAIL field");
    // Honeypot of the embedded form code: b_<u>_<id>, kept empty, against bot signups
    if (u && id && !(form.fields ?? []).some((field) => field.startsWith("b_"))) missing.push("no b_… honeypot field");
    return missing;
  },

  audit: checkAudiences,
};
