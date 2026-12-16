// steps/compareInteractions.js
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { CHECKS } from "../checks/index.js";
import { compareProbes } from "../utils/compare/compareProbes.js";
import { logger } from "../utils/logger.js";
import { screenshotDir } from "../utils/paths.js";
import { probeFile } from "./probePages.js";

const readProbe = (file) =>
  readFile(file, "utf8")
    .then(JSON.parse)
    .catch(() => null);

/**
 * Compares the probes before and after the update with every check, then runs
 * their audits on the "after" probe. A regression fails the update: the pull
 * request is left open. An audit only raises alerts: what it finds does not
 * come from the update, so it does not block it.
 * @param {Object} site - Normalized site config
 * @param {Object} options
 * @param {string} options.date
 * @param {"build"|"live"} options.before
 * @param {ReadonlyArray<Object>} [options.checks]
 * @returns {Promise<{ status: "OK"|"Fail", checked: boolean, problems: Array<Object>, pages: string[],
 *   audits: Object, alerts: Array<{ check: string, text: string }>, skipped: string[] }>}
 */
export async function compareInteractions(site, { date, before: beforeSource, checks = CHECKS }) {
  const empty = { status: "OK", checked: false, problems: [], pages: [], audits: {}, alerts: [], skipped: [] };
  const [before, after] = await Promise.all([
    readProbe(probeFile(site.name, date, "before")),
    readProbe(probeFile(site.name, date, "after")),
  ]);
  if (!before || !after) {
    logger.warn("Interactions not compared: a probe is missing");
    return empty;
  }

  const live = beforeSource === "live";
  const { problems, pages } = compareProbes(before, after, { checks, live });
  for (const problem of problems) {
    const subject = problem.key ? `${problem.label} ${problem.key}` : problem.label;
    logger.warn(`${problem.page} (${problem.device}): ${subject} — ${problem.detail}`);
  }

  const audits = {};
  const alerts = [];
  for (const check of checks) {
    if (!check.audit) continue;
    try {
      audits[check.id] = await check.audit(after, site);
      for (const text of check.alerts?.(audits[check.id]) ?? []) alerts.push({ check: check.id, text });
    } catch (err) {
      alerts.push({ check: check.id, text: `Audit failed: ${err.message}` });
    }
  }

  const result = {
    status: problems.length > 0 ? "Fail" : "OK",
    checked: true,
    problems,
    pages,
    audits,
    alerts,
    skipped: live ? checks.filter((check) => check.liveComparable === false).map((check) => check.label) : [],
  };
  const compareDir = screenshotDir(site.name, date, "compare");
  await mkdir(compareDir, { recursive: true });
  await writeFile(path.join(compareDir, "interactions.json"), JSON.stringify(result, null, 2));
  const log = result.status === "Fail" ? logger.warn : logger.success;
  log(`Interactions ${result.status}: ${problems.length} problems, ${alerts.length} alerts`);
  return result;
}
