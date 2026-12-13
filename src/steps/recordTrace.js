// steps/recordTrace.js
import { logger, redact } from "../utils/logger.js";
import { generateTraceReport } from "../utils/markdownGenerator.js";
import { commitMaintenance } from "./commitMaintenance.js";
import { createContent } from "./createContent.js";

/**
 * Leaves a trace of a run that did not update anything (Unchanged) or failed
 * (Error) on the maintenance website, so that every run is visible.
 * Never throws: a missing trace must not hide the real outcome.
 * @param {{ site: Object, status: "Unchanged"|"Error", version?: string|null, toolchain?: Object, stack?: Object, error?: string }} result
 * @param {{ date: string, dryRun?: boolean }} options
 * @returns {Promise<void>}
 */
export async function recordTrace(
  { site, status, version = null, toolchain = {}, stack = {}, error },
  { date, dryRun = false },
) {
  try {
    const report = generateTraceReport({ site, date, status, version, error: error && redact(error) });
    const params = { ...stack, hugo: toolchain.hugo, go: toolchain.go };
    await createContent(site, { date, status, version, report, params });
    if (!dryRun) await commitMaintenance(site, date);
  } catch (err) {
    logger.error(`Trace not recorded for ${site.name}: ${err.message}`);
  }
}
