// utils/modules/releaseNotes.js
import { logger } from "../logger.js";

/** Go pseudo-version: v0.0.0-20261211083300-8eae4331f261, v0.265.1-0.20261211185915-bc3f40176b3c… */
const PSEUDO_VERSION = /[-.]\d{14}-([0-9a-f]{12})$/;
const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;
/** At most this many lines quoted per release */
const MAX_LINES = 5;
const MAX_LINE_LENGTH = 300;

/** Releases of a repository, fetched once per run: sites share their modules */
const releasesCache = new Map();

/**
 * GitHub repository of a Hugo module: github.com/<owner>/<repo>[/vN].
 * Modules in a subfolder of a repository (prefixed tags) are left out.
 * @param {string} modulePath
 * @returns {{ owner: string, repo: string } | null}
 */
export function githubModule(modulePath) {
  const match = /^github\.com\/([\w.-]+)\/([\w.-]+)(?:\/(v\d+))?$/.exec(modulePath);
  return match ? { owner: match[1], repo: match[2] } : null;
}

/**
 * Git ref of a module version: the commit of a pseudo-version, the tag otherwise
 * @param {string} version
 * @returns {{ ref: string, tagged: boolean }}
 */
export function versionRef(version) {
  const clean = version.replace(/\+incompatible$/, "");
  const pseudo = PSEUDO_VERSION.exec(clean);
  return pseudo ? { ref: pseudo[1], tagged: false } : { ref: clean, tagged: true };
}

/**
 * Compares two semantic versions (v-prefix and +incompatible ignored)
 * @param {string} a
 * @param {string} b
 * @returns {number|null} <0, 0, >0, or null when one is not a semantic version
 */
export function compareVersions(a, b) {
  const [pa, pb] = [a, b].map((version) => SEMVER.exec(version.replace(/\+incompatible$/, "")));
  if (!pa || !pb) return null;
  for (let i = 1; i <= 3; i++) {
    const diff = Number(pa[i]) - Number(pb[i]);
    if (diff !== 0) return diff;
  }
  // A pre-release comes before its release; identifiers compare numerically when both are numbers
  if (!pa[4] || !pb[4]) return (pa[4] ? -1 : 0) + (pb[4] ? 1 : 0);
  const [ia, ib] = [pa[4].split("."), pb[4].split(".")];
  for (let i = 0; i < Math.min(ia.length, ib.length); i++) {
    const [na, nb] = [Number(ia[i]), Number(ib[i])];
    const numeric = Number.isInteger(na) && Number.isInteger(nb);
    if (numeric && na !== nb) return na - nb;
    if (!numeric && ia[i] !== ib[i]) {
      if (Number.isInteger(na)) return -1;
      if (Number.isInteger(nb)) return 1;
      return ia[i] < ib[i] ? -1 : 1;
    }
  }
  return ia.length - ib.length;
}

/**
 * Lines of a release body announcing a breaking change: the items of a
 * "Breaking changes" heading, lines mentioning "breaking", conventional commits with "!"
 * @param {string} [body]
 * @returns {string[]}
 */
export function breakingLines(body = "") {
  const lines = [];
  let inSection = false;
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^#{1,6}\s/.test(line)) {
      inSection = /breaking/i.test(line);
      continue;
    }
    const bullet = /^[-*+]\s+/.test(line);
    const conventional = /^(?:[-*+]\s+)?\w+(?:\([^)]*\))?!:/.test(line);
    if ((inSection && bullet) || conventional || /\bbreaking\b/i.test(line)) {
      const text = line.replace(/^[-*+]\s+/, "");
      lines.push(text.length > MAX_LINE_LENGTH ? `${text.slice(0, MAX_LINE_LENGTH - 1)}…` : text);
    }
  }
  return [...new Set(lines)].slice(0, MAX_LINES);
}

/**
 * Releases of a repository (the 100 latest), once per run
 * @param {Object} octokit
 * @param {{ owner: string, repo: string }} repository
 * @returns {Promise<Array<{ tag_name: string, html_url: string, body?: string }>>}
 */
function listReleases(octokit, { owner, repo }) {
  const key = `${owner}/${repo}`;
  if (!releasesCache.has(key)) {
    const request = octokit.rest.repos
      .listReleases({ owner, repo, per_page: 100 })
      .then(({ data }) => data.filter((release) => !release.draft))
      .catch((err) => {
        releasesCache.delete(key); // a later site may retry
        throw err;
      });
    releasesCache.set(key, request);
  }
  return releasesCache.get(key);
}

/**
 * Adds to each updated module the link to its changes and the breaking
 * changes announced by the releases between both versions (GitHub modules).
 * Never throws: the notes are a help, not a step of the maintenance.
 * @param {Array<{ path: string, before: string|null, after: string|null }>} updatedModules
 * @param {{ octokit?: Object|null }} [options] - Without client, links only
 * @returns {Promise<Array<Object>>} The modules with `compareUrl` and `breaking`
 *   ([{ tag, url, lines }]) when known
 */
export async function collectModuleChanges(updatedModules, { octokit = null } = {}) {
  return Promise.all(
    updatedModules.map(async (module) => {
      const repository = githubModule(module.path);
      if (!repository || !module.before || !module.after) return module;

      const [from, to] = [versionRef(module.before), versionRef(module.after)];
      const base = `https://github.com/${repository.owner}/${repository.repo}`;
      const changes = { ...module, compareUrl: `${base}/compare/${from.ref}...${to.ref}` };
      if (!from.tagged || !to.tagged) return changes;

      let breaking = [];
      if (octokit) {
        try {
          const releases = await listReleases(octokit, repository);
          breaking = releases
            .filter(({ tag_name: tag }) => compareVersions(tag, from.ref) > 0 && compareVersions(tag, to.ref) <= 0)
            .map((release) => ({ tag: release.tag_name, url: release.html_url, lines: breakingLines(release.body) }))
            .filter((release) => release.lines.length > 0)
            .sort((a, b) => compareVersions(a.tag, b.tag));
        } catch (err) {
          logger.warn(`Release notes of ${module.path} not read: ${err.message}`);
        }
      }

      // A new major version breaks by definition (semver), whatever its notes say
      if (majorOf(to.ref) > majorOf(from.ref)) {
        const line = `New major version (${from.ref} → ${to.ref}): breaking changes are likely`;
        const own = breaking.find((release) => release.tag === to.ref);
        if (own) own.lines.unshift(line);
        else breaking.push({ tag: to.ref, url: `${base}/releases/tag/${to.ref}`, lines: [line] });
      }
      return breaking.length > 0 ? { ...changes, breaking } : changes;
    })
  );
}

/**
 * Major number of a semantic version
 * @param {string} version
 * @returns {number} NaN when not a semantic version
 */
function majorOf(version) {
  return Number(SEMVER.exec(version)?.[1]);
}
