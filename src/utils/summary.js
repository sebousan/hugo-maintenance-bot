// utils/summary.js
import { appendFile } from "node:fs/promises";
import { logger, redact } from "./logger.js";

const ICONS = { OK: "✅", Fail: "❌", Error: "💥", Unchanged: "⏭️", Skipped: "⏸️" };

/**
 * Logs a recap of the run and, in GitHub Actions, writes it to the job summary
 * @param {Array<Object>} results - One result per site (see processSite)
 * @param {string} date - YYYY-MM-DD
 * @returns {Promise<void>}
 */
export async function writeSummary(results, date) {
  const counts = Object.groupBy(results, (result) => result.status);
  const recap = Object.entries(counts).map(([status, items]) => `${items.length} ${status}`).join(", ");
  logger.info(`Done: ${recap || "nothing to do"}`);
  const unpushed = results.filter((result) => result.reportError).map((result) => result.site.name);
  if (unpushed.length > 0) logger.error(`Reports not pushed: ${unpushed.join(", ")}`);

  const file = process.env.GITHUB_STEP_SUMMARY;
  if (!file || results.length === 0) return;

  const rows = results.map(({ site, status, version, prUrl, merged, error, reportError, diffPages = [] }) => {
    const pr = prUrl ? `[PR](${prUrl})${merged ? " merged" : " open"}` : "";
    const problem = error ?? (reportError && `⚠️ Report not pushed: ${reportError}`);
    const details = (problem ? redact(problem).split("\n")[0] : diffPages.join(", ")).replaceAll("|", "\\|");
    return `| ${site.title} | ${site.group} | ${version ?? site.version ?? "?"} | ${ICONS[status] ?? ""} ${status} | ${pr} | ${details} |`;
  });

  const markdown = [
    `## Hugo modules maintenance — ${date}`,
    "",
    "| Site | Group | Hugolify | Status | Pull request | Details |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows,
    "",
  ].join("\n");

  await appendFile(file, `${markdown}\n`);
}
