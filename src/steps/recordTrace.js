// steps/recordTrace.js
import { logger, redact } from "../utils/logger.js";
import { generateTraceReport } from "../utils/report/markdownGenerator.js";
import { commitMaintenance } from "./commitMaintenance.js";
import { createContent } from "./createContent.js";

/**
 * Leaves a trace of a run that did not update anything (Unchanged), was
 * postponed by the open pull request of a previous update (Pending) or failed
 * (Error) on the maintenance website, so that every run is visible.
 * Never throws: a missing trace must not hide the real outcome.
 * @param {{ site: Object, status: "Unchanged"|"Pending"|"Error", version?: string|null, toolchain?: Object,
 *   stack?: Object, error?: string, prUrl?: string|null, packages?: Object }} result
 *   `packages`: see updatePackages (Unchanged: why the packages could not be updated)
 * @param {{ date: string, dryRun?: boolean }} options
 * @returns {Promise<void>}
 */
export async function recordTrace(
  { site, status, version = null, toolchain = {}, stack = {}, error, prUrl = null, packages = null },
  { date, dryRun = false },
) {
  try {
    const report = generateTraceReport({ site, date, status, version, error: error && redact(error), prUrl, packages });
    const params = { ...stack, hugo: toolchain.hugo, go: toolchain.go, pullRequest: prUrl };
    await createContent(site, { date, status, version, report, params });
    if (!dryRun) await commitMaintenance(site, date);
  } catch (err) {
    logger.error(`Trace not recorded for ${site.name}: ${err.message}`);
  }
}
