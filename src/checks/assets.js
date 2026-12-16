// checks/assets.js — files of the site (CSS, JavaScript, fonts…) that fail after the update

/** Images and videos are blocked by the probe: their failures are expected */
const IGNORED_TYPES = new Set(["image", "media"]);

/**
 * Key of an asset: its path without origin, query nor fingerprint, so that the same
 * file matches before and after the update (main.4f2a9c81.css and main.9b03e7d2.css)
 * @param {string} url
 * @returns {string}
 */
export function assetKey(url) {
  const { pathname } = new URL(url);
  return pathname.replace(/\.[a-f0-9]{8,}(?=\.[a-z0-9]+$)/i, ".*");
}

/** @type {import("./index.js").Check} */
export const assets = {
  id: "assets",
  label: "file",

  /** Records the requests of the site itself that fail (HTTP ≥ 400, or no answer) */
  setup(page, { origin }) {
    const failed = new Map();
    const record = (request, reason) => {
      if (IGNORED_TYPES.has(request.resourceType()) || request.isNavigationRequest()) return;
      if (new URL(request.url()).origin !== origin) return; // third-party files: not part of the site
      // First cause wins: a 404 is often followed by an aborted request, less telling
      const key = assetKey(request.url());
      if (!failed.has(key)) failed.set(key, { type: request.resourceType(), reason });
    };
    page.on("response", (response) => {
      if (response.status() >= 400) record(response.request(), `HTTP ${response.status()}`);
    });
    page.on("requestfailed", (request) => record(request, request.failure()?.errorText ?? "failed"));
    return failed;
  },

  async probe(page, ctx, failed) {
    return [...failed].map(([key, { type, reason }]) => ({ key, type, reason })).sort((a, b) => a.key.localeCompare(b.key));
  },

  compare(before = [], after = []) {
    const known = new Set(before.map((asset) => asset.key));
    return after
      .filter((asset) => !known.has(asset.key))
      .map((asset) => ({ key: asset.key, detail: `${asset.type}: ${asset.reason}` }));
  },
};
