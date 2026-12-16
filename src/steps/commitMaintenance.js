// steps/commitMaintenance.js
import { pathExists } from "../utils/file.js";
import { logger } from "../utils/logger.js";
import { contentDir, screenshotDir } from "../utils/paths.js";
import { commitAndPush } from "../utils/git/pushChanges.js";

/**
 * Commits and pushes the screenshots and the report of a site to the
 * maintenance repository (the working directory). Only these paths are
 * committed, whatever else is in the working tree.
 * @param {Object} site - Normalized site config
 * @param {string} date - YYYY-MM-DD
 * @param {{ attempts?: number }} [options]
 * @returns {Promise<boolean>} True when something was pushed
 */
export async function commitMaintenance(site, date, { attempts = 3 } = {}) {
  const candidates = [screenshotDir(site.name, date), contentDir(site.name)];
  const paths = [];
  for (const candidate of candidates) if (await pathExists(candidate)) paths.push(candidate);
  if (paths.length === 0) return false;

  const message = `chore: maintenance report for ${site.name} (${date})`;
  const pushed = await commitAndPush(paths, message, { attempts, label: "Screenshots and report" });
  if (!pushed) logger.info(`Nothing to commit for ${site.name}.`);
  return pushed;
}
