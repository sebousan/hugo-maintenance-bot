// utils/secrets.js — secrets of the environment (GitHub Actions secrets, or .env locally)

/** Variables holding secrets: never handed to third-party code, masked in the logs */
export const SECRET_ENV_PATTERN = /TOKEN|SECRET|PASSWORD|WEBHOOK|API_KEY|PRIVATE_KEY|^SMTP_|^GIT_CONFIG_/i;

/**
 * Suffix of the per-site secrets: the site name in upper case ("le52-avocats" → "LE52_AVOCATS")
 * @param {Object} site
 * @returns {string}
 */
export const secretSuffix = (site) => site.name.toUpperCase().replace(/[^A-Z0-9]/g, "_");

/**
 * Reads a secret for a site: <BASE>_<SITE> first (an account of the client),
 * then <BASE> (the shared account). An empty value counts as missing.
 * @param {string} base - e.g. "NETLIFY_AUTH_TOKEN"
 * @param {Object} site - Normalized site config
 * @param {Record<string, string|undefined>} [env]
 * @returns {{ name: string|null, value: string|null, names: string[] }} names: the variables looked up
 */
export function siteSecret(base, site, env = process.env) {
  const names = [`${base}_${secretSuffix(site)}`, base];
  const name = names.find((candidate) => env[candidate]) ?? null;
  return { name, value: name ? env[name] : null, names };
}
