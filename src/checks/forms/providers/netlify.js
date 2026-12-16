// checks/forms/providers/netlify.js — Netlify Forms
import { logger } from "../../../utils/logger.js";
import { siteSecret } from "../../../utils/secrets.js";
import { fieldNames, getJson, isAuthError } from "./helpers.js";

const API = "https://api.netlify.com/api/v1";

/** Fields Netlify does not need to have registered: injected by Netlify, or buttons */
const IGNORED_FIELDS = new Set(["form-name"]);
const IGNORED_TYPES = new Set(["submit", "button", "reset"]);

/**
 * Reads the <form> tags of an HTML page: name, and whether it still carries the Netlify attribute
 * @param {string} html
 * @returns {Array<{ name: string, netlify: boolean }>}
 */
export function readFormTags(html) {
  return [...html.matchAll(/<form\b([^>]*)>/gi)].map(([, attributes]) => {
    const name = attributes.match(/\sname\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    return {
      name: name ? (name[1] ?? name[2] ?? name[3]) : "",
      netlify: /\s(?:data-netlify|netlify)(?=[\s=/]|$)/i.test(attributes),
    };
  });
}

/**
 * Host names a Netlify project answers to
 * @param {Object} project - Site object of the Netlify API
 * @returns {string[]}
 */
function projectHosts(project) {
  const hosts = [project.custom_domain, ...(project.domain_aliases ?? [])];
  for (const url of [project.url, project.ssl_url]) if (url && URL.canParse(url)) hosts.push(new URL(url).hostname);
  return hosts.filter(Boolean).map((host) => host.toLowerCase().replace(/^www\./, ""));
}

/**
 * Finds the Netlify project of the site: netlify.siteId of the config, or the
 * project whose domain is the host of website.url
 * @returns {Promise<string|null>}
 */
async function findProjectId(site, options) {
  if (site.netlify?.siteId) return String(site.netlify.siteId);
  const host = new URL(site.website.url).hostname.toLowerCase().replace(/^www\./, "");
  for (let page = 1; page <= 10; page++) {
    const { status, data } = await getJson(`${API}/sites?filter=all&per_page=100&page=${page}`, options);
    if (!data) throw Object.assign(new Error(`HTTP ${status}`), { status });
    const project = data.find((item) => projectHosts(item).includes(host));
    if (project) return project.id;
    if (data.length < 100) return null;
  }
  return null;
}

/**
 * Checks with the Netlify API that each form is registered, with its fields.
 * Skipped without token: NETLIFY_AUTH_TOKEN_<SITE>, or NETLIFY_AUTH_TOKEN.
 * @returns {Promise<Array<{ form: Object, ok: boolean|null, text: string }>>}
 */
async function checkRegistration(forms, site, { env, ...options }) {
  const secret = siteSecret("NETLIFY_AUTH_TOKEN", site, env);
  if (!secret.value) {
    logger.info(`Netlify API not checked: no ${secret.names.join(" nor ")}`);
    return [];
  }
  const api = { ...options, token: secret.value };
  try {
    const id = await findProjectId(site, api);
    if (!id) return forms.map((form) => ({ form, ok: false, text: `no Netlify project for ${site.website.url} with ${secret.name}` }));
    const { status, data } = await getJson(`${API}/sites/${encodeURIComponent(id)}/forms`, api);
    if (!data) throw Object.assign(new Error(`HTTP ${status}`), { status });

    return forms.map((form) => {
      const registered = data.find((item) => item.name === form.name);
      if (!registered) return { form, ok: false, text: "not registered in Netlify (form detection disabled?)" };
      const known = new Set((registered.fields ?? []).map((field) => field?.name ?? field));
      const fields = (form.fields ?? []).filter((field) => !IGNORED_TYPES.has(field.split(":")[1]?.replace("*", "")));
      const missing = fieldNames({ fields }).filter((name) => !IGNORED_FIELDS.has(name) && !known.has(name));
      if (missing.length) return { form, ok: null, text: `fields not in Netlify's registration: ${missing.join(", ")}` };
      return { form, ok: true, text: "registered in Netlify, same fields" };
    });
  } catch (err) {
    const text = isAuthError(err.status) ? `${secret.name} refused (${err.message})` : `Netlify API error (${err.message})`;
    return forms.map((form) => ({ form, ok: isAuthError(err.status) ? false : null, text }));
  }
}

/** @type {import("./index.js").FormProvider} */
export const netlify = {
  id: "netlify",
  name: "Netlify Forms",
  // Posts to the site itself, handled by Netlify: the endpoint is never called
  checkEndpoint: false,

  match: (form) => form.netlify,

  requirements(form) {
    return form.name ? [] : ["no name attribute: Netlify needs one"];
  },

  /**
   * Checks on the live site that Netlify processed the forms. At deploy, Netlify
   * removes the data-netlify (or netlify) attribute of each form it registers: a form
   * that still carries it in production was not processed (form detection disabled?).
   * Reading the pages only (plain GET): nothing is sent.
   * Then, with a Netlify token, checks the registration of each form (see checkRegistration).
   */
  async audit(forms, site, { fetchImpl = fetch, timeout = 10_000, env = process.env } = {}) {
    const findings = [];
    const pages = Map.groupBy(forms.filter((form) => form.name), (form) => form.page);

    for (const [pagePath, pageForms] of pages) {
      let tags;
      try {
        const response = await fetchImpl(new URL(pagePath, site.website.url).href, { signal: AbortSignal.timeout(timeout) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        tags = readFormTags(await response.text());
      } catch (err) {
        for (const form of pageForms) findings.push({ form, ok: null, text: `live page not read (${err.message})` });
        continue;
      }
      for (const form of pageForms) {
        const live = tags.find((tag) => tag.name === form.name);
        if (!live) findings.push({ form, ok: null, text: "not in the live page (not deployed yet?)" });
        else if (live.netlify) {
          logger.warn(`Netlify form "${form.name}" of ${pagePath} not processed in production`);
          findings.push({ form, ok: false, text: "not processed by Netlify in production: form detection disabled?" });
        } else findings.push({ form, ok: true, text: "processed by Netlify in production" });
      }
    }
    const named = forms.filter((form) => form.name);
    if (named.length) findings.push(...(await checkRegistration(named, site, { fetchImpl, timeout, env })));
    return findings;
  },
};
