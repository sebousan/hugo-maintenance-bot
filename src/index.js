// index.js
import { processSite } from "./processSite.js";
import { recordTrace } from "./steps/recordTrace.js";
import { syncPullRequests } from "./steps/syncPullRequests.js";
import { isCI } from "./utils/ci.js";
import { logger } from "./utils/logger.js";
import { notify } from "./utils/notifiers/index.js";
import { writePullRequestsSummary, writeSummary } from "./utils/report/summary.js";
import { loadSites, selectSites } from "./utils/config/websites.js";

/**
 * Runs the maintenance: Hugo modules and Node packages
 * @param {Object|string|null} [options] - Options, or the target alone (legacy signature)
 * @param {string|null} [options.target] - null = every site, a group (datas/<group>/) or a site name
 * @param {boolean} [options.dryRun] - No push, pull request, merge, maintenance commit or notification
 * @param {boolean} [options.systemHugo] - Build with the hugo of the PATH, not the version pinned for each site
 * @param {boolean} [options.pullRequests] - Only follow up the pull requests of failed updates (see syncPullRequests)
 * @returns {Promise<Array<Object>>} One result per site; status is OK, Fail, Unchanged or Error
 *   (pullRequests: one result per pull request; status is Open, Fixed, Closed or Error)
 */
export async function main(options = {}) {
  const {
    target = null,
    dryRun = false,
    systemHugo = false,
    pullRequests = false,
  } = typeof options === "string" || options === null ? { target: options } : options;

  if (pullRequests) {
    // Every site: titles and URLs of the notifications
    const { sites } = await loadSites(null);
    const results = await syncPullRequests({ sites, dryRun });
    await writePullRequestsSummary(results);
    return results;
  }

  const { sites, errors, scope } = await loadSites(target);
  if (sites.length === 0 && errors.length === 0) throw new Error(`No site found for "${target ?? "all"}"`);

  // `autoUpdate: false`: never processed in CI, locally only when the site is targeted by name
  const ci = isCI();
  const { toProcess, skipped } = selectSites(sites, { scope, ci });

  const date = new Date().toISOString().slice(0, 10);
  logger.info(`Processing ${toProcess.length} site(s) on ${date}${dryRun ? " (dry run)" : ""}…`);
  if (skipped.length > 0) {
    const how = ci ? "never processed in CI: run it locally by name" : "target the site by name to process it";
    logger.info(`Skipped (autoUpdate: false, ${how}): ${skipped.map((site) => site.name).join(", ")}`);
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
      // Versions found before the failure (see processSite), for the report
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
