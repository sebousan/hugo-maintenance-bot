// utils/config/validateSite.js
import { DEVICES, PACKAGE_MANAGERS } from "../../config.js";

const NAME_PATTERN = /^[a-z0-9][a-z0-9_-]*$/i;
const REPO_PATTERN = /^[\w.-]+\/[\w.-]+$/;
const BRANCH_PATTERN = /^(?!-)(?!.*\.\.)(?!.*\/\/)[\w./-]+(?<![/.])$/;
const PAGE_PATTERN = /^\/(?!\/)\S*$/;
const VERSION_PATTERN = /^v\d+$/;
const NETLIFY_SITE_ID_PATTERN = /^[\w.-]+$/;

/**
 * Validates a site config and fills in the defaults. Its values end up in
 * file paths, git arguments and URLs: anything unexpected is rejected.
 * @param {unknown} raw - Parsed YAML
 * @param {{ group: string, file: string }} source - Group folder and file path
 * @returns {Object} Normalized site config
 * @throws {Error} When the config is invalid
 */
export function normalizeSite(raw, { group, file }) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("empty or invalid YAML");

  const { name, repository = {}, website = {} } = raw;

  if (!NAME_PATTERN.test(name ?? "")) {
    throw new Error(`"name" must only contain letters, digits, "-" or "_" (got "${name}")`);
  }

  const provider = repository.provider ?? "github";
  if (provider !== "github") {
    throw new Error(`repository.provider "${provider}" is not supported yet (only "github")`);
  }
  if (!REPO_PATTERN.test(repository.repo ?? "") || repository.repo.split("/").some((part) => /^\.+$/.test(part))) {
    throw new Error(`"repository.repo" must look like "owner/repo" (got "${repository.repo}")`);
  }
  const branch = String(repository.branch ?? "main");
  if (!BRANCH_PATTERN.test(branch)) throw new Error(`invalid "repository.branch": "${branch}"`);

  if (!URL.canParse(website.url) || !["http:", "https:"].includes(new URL(website.url).protocol)) {
    throw new Error(`"website.url" must be an http(s) URL (got "${website.url}")`);
  }

  const pages = website.pages?.length ? website.pages.map(String) : ["/"];
  for (const page of pages) {
    if (!PAGE_PATTERN.test(page) || page.split("/").includes("..")) {
      throw new Error(`invalid page "${page}" (must be a path starting with "/")`);
    }
  }

  const screenshots = raw.screenshots?.length ? raw.screenshots.map(String) : Object.keys(DEVICES);
  for (const device of screenshots) {
    if (!Object.hasOwn(DEVICES, device)) {
      throw new Error(`unknown screenshot device "${device}" (use ${Object.keys(DEVICES).join(", ")})`);
    }
  }

  // `version: 2` is accepted as "v2"
  const version = raw.version == null ? null : String(raw.version).replace(/^(\d+)$/, "v$1");
  if (version && !VERSION_PATTERN.test(version)) {
    throw new Error(`"version" must look like "v1" or "v2" (got "${raw.version}")`);
  }

  if (raw.packageManager != null && !PACKAGE_MANAGERS.includes(raw.packageManager)) {
    throw new Error(`"packageManager" must be one of ${PACKAGE_MANAGERS.join(", ")}`);
  }

  // Optional: the Netlify project is otherwise found from website.url with the Netlify token
  if (raw.netlify?.siteId != null && !NETLIFY_SITE_ID_PATTERN.test(String(raw.netlify.siteId))) {
    throw new Error(`invalid "netlify.siteId": "${raw.netlify.siteId}"`);
  }

  if (raw.autoUpdate != null && typeof raw.autoUpdate !== "boolean") {
    throw new Error(`"autoUpdate" must be true or false (got "${raw.autoUpdate}")`);
  }

  return {
    ...raw,
    group,
    file,
    title: raw.title ?? name,
    locale: raw.locale ?? "en-US",
    version,
    autoUpdate: raw.autoUpdate ?? true,
    repository: { ...repository, provider, branch },
    website: { ...website, pages },
    screenshots: [...new Set(screenshots)],
  };
}
