// utils/config/websites.js
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import YAML from "yaml";
import { DATAS_DIR } from "../../config.js";
import { logger } from "../logger.js";
import { normalizeSite } from "./validateSite.js";

const isYamlFile = (file) => /\.ya?ml$/i.test(file);

/**
 * Lists the groups: sub-folders of datas/ (e.g. subscribers, uncinqify, others)
 * @returns {Promise<string[]>}
 */
export async function listGroups() {
  try {
    const entries = await readdir(DATAS_DIR, { withFileTypes: true });
    return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  } catch (err) {
    if (err.code === "ENOENT") throw new Error(`Folder "${DATAS_DIR}/" not found in ${process.cwd()}`);
    throw err;
  }
}

/**
 * Loads and validates the sites of a group. Invalid configs are skipped and reported.
 * @param {string} group
 * @param {Array<{ file: string, group: string, error: string }>} errors - Receives invalid configs
 * @returns {Promise<Object[]>}
 */
async function loadGroup(group, errors) {
  const dir = path.join(DATAS_DIR, group);
  const files = (await readdir(dir)).filter(isYamlFile).sort();
  const sites = [];

  for (const file of files) {
    const filePath = path.join(dir, file);
    try {
      const raw = YAML.parse(await readFile(filePath, "utf8"));
      sites.push(normalizeSite(raw, { group, file: filePath }));
    } catch (err) {
      logger.error(`Invalid site config ${filePath}: ${err.message}`);
      errors.push({ file: filePath, group, error: err.message });
    }
  }

  return sites;
}

/**
 * Loads the sites to process:
 *  - no target → every site of every group
 *  - a group name (datas/<group>/) → the sites of this group
 *  - a site name → this site only
 * @param {string|null} [target]
 * @returns {Promise<{
 *   sites: Object[],
 *   errors: Array<{ file: string, group: string, error: string }>,
 *   scope: "all"|"group"|"site"
 * }>}
 */
export async function loadSites(target = null) {
  const groups = await listGroups();
  const isGroup = Boolean(target) && groups.includes(target);
  const errors = [];
  const sites = [];

  for (const group of isGroup ? [target] : groups) {
    sites.push(...(await loadGroup(group, errors)));
  }

  const names = sites.map((site) => site.name);
  const duplicates = names.filter((name, index) => names.indexOf(name) !== index);
  if (duplicates.length) logger.warn(`Duplicated site names: ${[...new Set(duplicates)].join(", ")}`);

  if (!target || isGroup) {
    logger.info(`Loaded ${sites.length} site(s) from ${isGroup ? `${DATAS_DIR}/${target}` : DATAS_DIR}`);
    return { sites, errors, scope: isGroup ? "group" : "all" };
  }

  // Site name: only its own config errors matter
  const site = sites.find((candidate) => candidate.name === target);
  const ownErrors = errors.filter((error) => path.parse(error.file).name === target);
  return { sites: site ? [site] : [], errors: ownErrors, scope: "site" };
}

/**
 * Splits the loaded sites into the ones to process and the ones left out:
 * a site with `autoUpdate: false` is never processed in CI, and locally only when targeted by name
 * @param {Array<Object>} sites - Normalized site configs
 * @param {{ scope: "all"|"group"|"site", ci: boolean }} options
 * @returns {{ toProcess: Array<Object>, skipped: Array<Object> }}
 */
export function selectSites(sites, { scope, ci }) {
  const manual = scope === "site" && !ci;
  const skipped = manual ? [] : sites.filter((site) => !site.autoUpdate);
  return { toProcess: sites.filter((site) => !skipped.includes(site)), skipped };
}
