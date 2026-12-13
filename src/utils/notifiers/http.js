// utils/notifiers/http.js

/**
 * POSTs a JSON payload, failing on timeout or non-2xx responses
 * (fetch does not throw on HTTP errors by itself)
 * @param {string} url
 * @param {unknown} body
 * @param {{ timeoutMs?: number }} [options]
 * @returns {Promise<void>}
 */
export async function postJson(url, body, { timeoutMs = 10_000 } = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
}
