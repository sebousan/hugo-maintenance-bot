// checks/forms/providers/helpers.js — shared by the form providers

/**
 * Absolute URL of a form action, null when it cannot be parsed
 * @param {Object} form - Form of probe.json
 * @param {string} baseUrl - URL of the page or of the site
 * @returns {URL|null}
 */
export function actionUrl(form, baseUrl) {
  try {
    return new URL(form.action || "", baseUrl);
  } catch {
    return null;
  }
}

/**
 * Names of the fields of a form ("EMAIL:email*" → "EMAIL")
 * @param {Object} form
 * @returns {string[]}
 */
export const fieldNames = (form) => (form.fields ?? []).map((field) => field.split(":")[0]);

/**
 * Whether the form has a field of this name
 * @param {Object} form
 * @param {string} name
 * @returns {boolean}
 */
export const hasField = (form, name) => fieldNames(form).includes(name);

/**
 * Reads a JSON API with a bearer token (GET only: nothing is changed)
 * @param {string} url
 * @param {Object} options
 * @param {string} options.token
 * @param {typeof fetch} [options.fetchImpl]
 * @param {number} [options.timeout]
 * @returns {Promise<{ status: number, data: any }>} data is null when the answer is not OK
 */
export async function getJson(url, { token, fetchImpl = fetch, timeout = 10_000 }) {
  const response = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "User-Agent": "hugo-maintenance-bot" },
    signal: AbortSignal.timeout(timeout),
  });
  return { status: response.status, data: response.ok ? await response.json() : null };
}

/** Statuses of a refused token */
export const isAuthError = (status) => status === 401 || status === 403;
