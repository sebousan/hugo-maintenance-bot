// index.js
import { processSite } from "./processSite.js";
import { recordTrace } from "./steps/recordTrace.js";
import { logger } from "./utils/logger.js";
import { notify } from "./utils/notifiers/index.js";
import { writeSummary } from "./utils/summary.js";
import { loadSites } from "./utils/websites.js";

/**
 * Runs the Hugo modules maintenance
 * @param {Object|string|null} [options] - Options, or the target alone (legacy signature)
 * @param {string|null} [options.target] - null = every site, a group (datas/<group>/) or a site name
 * @param {boolean} [options.dryRun] - No push, pull request, merge, maintenance commit or notification
 * @param {boolean} [options.systemHugo] - Build with the hugo of the PATH, not the version pinned for each site
 * @returns {Promise<Array<Object>>} One result per site; status is OK, Fail, Unchanged or Error
 */
export async function main(options = {}) {
  const { target = null, dryRun = false, systemHugo = false } =
    typeof options === "string" || options === null ? { target: options } : options;

  const { sites, errors, scope } = await loadSites(target);
  if (sites.length === 0 && errors.length === 0) throw new Error(`No site found for "${target ?? "all"}"`);

  // `autoUpdate: false` keeps a site out of automatic runs (all sites, a group);
  // naming the site explicitly still processes it
  const skipped = scope === "site" ? [] : sites.filter((site) => !site.autoUpdate);
  const toProcess = sites.filter((site) => !skipped.includes(site));

  const date = new Date().toISOString().slice(0, 10);
  logger.info(`Processing ${toProcess.length} site(s) on ${date}${dryRun ? " (dry run)" : ""}…`);
  if (skipped.length > 0) {
    logger.info(`Skipped (autoUpdate: false): ${skipped.map((site) => site.name).join(", ")}`);
  }

  const results = [
    // Invalid configs are reported as errors, without stopping the others
    ...errors.map(({ file, group, error }) => ({
      site: { name: file, title: file, group },
      status: "Error",
      error: `Invalid config: ${error}`,
    })),
    ...skipped.map((site) => ({ site, status: "Skipped", version: site.version })),
  ];

  for (const site of toProcess) {
    logger.group(`${site.title} (${site.group})`);
    try {
      results.push(await processSite(site, { date, dryRun, systemHugo }));
    } catch (err) {
      logger.error(`${site.name}: ${err.message}`);
      // Versions found before the failure (see updateModules), for the report
      const { version = null, toolchain, stack } = err.report ?? {};
      const result = { site, status: "Error", version, error: err.message };
      results.push(result);
      await recordTrace({ ...result, toolchain, stack }, { date, dryRun });
      if (!dryRun) await notify(result);
    } finally {
      logger.groupEnd();
    }
  }

  await writeSummary(results, date);
  return results;
}
