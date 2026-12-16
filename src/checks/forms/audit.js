// checks/forms/audit.js — checks the forms against their provider, never sending anything
import { logger } from "../../utils/logger.js";
import { actionUrl } from "./providers/helpers.js";
import { PROVIDERS } from "./providers/index.js";

/** Statuses showing an endpoint exists: 405 is an endpoint that only accepts POST */
const isReachable = (status) => status < 400 || status === 405;

/**
 * Lists the forms of a probe once each (the same form is read on every device)
 * @param {Object} probe - probe.json (see probePages)
 * @param {string} siteUrl - Production URL of the site
 * @returns {Array<Object>} forms with { page, pageUrl }
 */
export function collectForms(probe = {}, siteUrl) {
  const forms = new Map();
  for (const [pagePath, devices] of Object.entries(probe)) {
    for (const { forms: found } of Object.values(devices)) {
      for (const form of found ?? []) {
        const id = `${pagePath} ${form.key}`;
        if (!forms.has(id)) forms.set(id, { ...form, page: pagePath, pageUrl: new URL(pagePath, siteUrl).href });
      }
    }
  }
  return [...forms.values()];
}

/**
 * Checks that an endpoint answers. A HEAD request only: no data is sent, nothing is subscribed.
 * @param {string} url
 * @param {{ fetchImpl?: typeof fetch, timeout?: number }} [options]
 * @returns {Promise<{ ok: boolean, text: string }>}
 */
export async function checkEndpoint(url, { fetchImpl = fetch, timeout = 10_000 } = {}) {
  try {
    const response = await fetchImpl(url, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(timeout) });
    if (isReachable(response.status)) return { ok: true, text: `endpoint answers (HTTP ${response.status})` };
    logger.warn(`Form endpoint ${url} answered HTTP ${response.status}`);
    return { ok: false, text: `endpoint answers HTTP ${response.status}` };
  } catch (err) {
    logger.warn(`Form endpoint ${url} unreachable: ${err.message}`);
    return { ok: false, text: `endpoint unreachable (${err.message})` };
  }
}

/**
 * Checks every form against its provider (see providers/index.js):
 * its requirements, its endpoint, and the provider's own audit
 * @param {Object} probe - probe.json after the update
 * @param {Object} site - Normalized site config
 * @param {Object} [options]
 * @param {ReadonlyArray<Object>} [options.providers]
 * @param {typeof fetch} [options.fetchImpl]
 * @param {number} [options.timeout]
 * @returns {Promise<{ forms: Array<{ page: string, key: string, provider: string }>,
 *   findings: Array<{ page: string, form: string, provider: string, ok: boolean|null, text: string }> }>}
 *   ok: true checked, false problem (alert), null not checked
 */
export async function auditForms(probe, site, { providers = PROVIDERS, ...options } = {}) {
  const siteHost = new URL(site.website.url).host;
  const forms = collectForms(probe, site.website.url).map((form) => ({
    ...form,
    provider: providers.find((provider) => provider.match(form, { pageUrl: form.pageUrl })) ?? null,
  }));

  const findings = [];
  const add = (form, ok, text) => findings.push({ page: form.page, form: form.key, provider: form.provider?.name ?? "other", ok, text });
  const endpoints = new Map(); // one request per endpoint

  for (const form of forms) {
    for (const text of form.provider?.requirements?.(form, { pageUrl: form.pageUrl }) ?? []) add(form, false, text);

    const url = actionUrl(form, form.pageUrl);
    const external = url && /^https?:$/.test(url.protocol) && url.host !== siteHost;
    if (form.provider && !form.provider.checkEndpoint) continue; // the provider checks it its own way
    if (!external) {
      add(form, null, "endpoint of the site: not called (it would run it)");
      continue;
    }
    if (!endpoints.has(url.href)) endpoints.set(url.href, await checkEndpoint(url.href, options));
    const { ok, text } = endpoints.get(url.href);
    add(form, ok, text);
  }

  for (const provider of providers) {
    if (!provider.audit) continue;
    const own = forms.filter((form) => form.provider === provider);
    if (own.length === 0) continue;
    try {
      for (const { form, ok, text } of await provider.audit(own, site, options)) add(form, ok, text);
    } catch (err) {
      for (const form of own) add(form, null, `${provider.name} audit failed (${err.message})`);
    }
  }

  return {
    forms: forms.map((form) => ({ page: form.page, key: form.key, provider: form.provider?.name ?? "other" })),
    findings,
  };
}
