// checks/forms/providers/brevo.js — Brevo forms (newsletter), see https://www.hugolify.io/docs/getting-started/form/
import { actionUrl, hasField } from "./helpers.js";

/** @type {import("./index.js").FormProvider} */
export const brevo = {
  id: "brevo",
  name: "Brevo",
  checkEndpoint: true,

  match: (form, { pageUrl }) => /(^|\.)sibforms\.com$/i.test(actionUrl(form, pageUrl)?.hostname ?? ""),

  requirements(form) {
    const missing = [];
    if (!hasField(form, "EMAIL")) missing.push("no EMAIL field (Brevo attributes are upper case)");
    if (!hasField(form, "locale")) missing.push("no hidden locale field");
    if (!hasField(form, "email_address_check")) missing.push("no email_address_check honeypot");
    return missing;
  },
};
