// utils/markdownGenerator.js
import { screenshotUrl } from "./paths.js";

/** GitHub refuses pull request bodies over 65,536 characters */
const MAX_PR_BODY_LENGTH = 60_000;

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Formats a YYYY-MM-DD date (read as UTC, so the day never shifts)
 * @param {string|Date} date
 * @param {string} [locale]
 * @param {Intl.DateTimeFormatOptions} [options]
 * @returns {string}
 */
export function formatDate(date, locale = "en-US", options = {}) {
  return new Date(date).toLocaleDateString(locale, { timeZone: "UTC", ...options });
}

/**
 * Describes why a page/device comparison failed
 * @param {Object} result - Comparison result of one page on one device
 * @returns {string}
 */
function describeProblem(result) {
  switch (result.reason) {
    case "missing":
      return "screenshot missing (capture failed)";
    case "error":
      return `comparison failed (${result.error})`;
    case "size":
      return `${result.diffPercent}% different (page size changed)`;
    default:
      return `${result.diffPercent}% different`;
  }
}

/**
 * Generates the date section
 * @param {string} date
 * @param {string} [locale]
 * @returns {string}
 */
export function generateDateSection(date, locale = "en-US") {
  const formatted = formatDate(date, locale, { weekday: "long", year: "numeric", month: "long", day: "numeric" });
  return `## Date\n\n${formatted}\n`;
}

/**
 * Generates the status section, with the problematic pages when the comparison failed
 * @param {Object} params
 * @param {Object} params.site
 * @param {string} params.date
 * @param {Object} params.comparison - Result of compareScreenshots
 * @param {string|null} [params.version] - Hugolify major version
 * @param {boolean} [params.includeImages] - Embed the diff images
 * @returns {string}
 */
export function generateStatusSection({ site, date, comparison, version = null, includeImages = true }) {
  const lines = ["## Status", "", comparison.status === "Fail" ? "❌ Failed" : "✅ Success"];
  if (version) lines.push("", `Hugolify: **${version}**`);

  if (comparison.status === "Fail" && comparison.diffPages.length > 0) {
    lines.push("", "## Problematic pages");

    for (const pagePath of comparison.diffPages) {
      lines.push("", `### ${pagePath}`, "");
      const problems = Object.entries(comparison.details[pagePath] ?? {}).filter(([, result]) => result.hasProblem);

      for (const [device, result] of problems) {
        lines.push(`- ${capitalize(device)}: ${describeProblem(result)}`);
      }
      if (includeImages) {
        for (const [device, result] of problems) {
          if (!result.hasDiffImage) continue;
          const url = screenshotUrl(site.name, date, "compare", pagePath, device);
          lines.push("", `![Diff ${device}](${url} "Diff - ${device}")`);
        }
      }
    }
  }

  return `${lines.join("\n")}\n`;
}

/**
 * Generates the updated modules section: one row per module, version before and after
 * @param {Array<{ path: string, before: string|null, after: string|null }>} [updatedModules]
 * @returns {string}
 */
export function generateModulesSection(updatedModules = []) {
  if (updatedModules.length === 0) return "## Updated modules\n\nNo modules updated.\n";

  const rows = updatedModules.map(({ path, before, after }) => `| \`${path}\` | ${before ?? "—"} | ${after ?? "—"} |`);
  return ["## Updated modules", "", "| Module | Before | After |", "| --- | --- | --- |", ...rows, ""].join("\n");
}

/**
 * Generates the pull request section
 * @param {string|null} prUrl
 * @param {boolean} [merged]
 * @returns {string}
 */
export function generatePrSection(prUrl, merged = false) {
  if (!prUrl) return "";
  return `## Pull request\n\n${prUrl}${merged ? " (merged)" : " (open)"}\n`;
}

/**
 * Generates the before/after screenshots of every page, grouped by page then device
 * @param {Object} site
 * @param {string} date
 * @returns {string}
 */
export function generateScreenshotsSection(site, date) {
  const sections = [];

  for (const pagePath of site.website.pages) {
    const lines = [`## Page ${pagePath}`];
    for (const device of site.screenshots) {
      const before = screenshotUrl(site.name, date, "before", pagePath, device);
      const after = screenshotUrl(site.name, date, "after", pagePath, device);
      lines.push(
        "",
        `### ${capitalize(device)}`,
        "",
        "| Before | After |",
        "|--------|-------|",
        `| ![Before](${before} "Before - ${device}") | ![After](${after} "After - ${device}") |`
      );
    }
    sections.push(`${lines.join("\n")}\n`);
  }

  return sections.join("\n");
}

/**
 * Generates the short report of a run without module update, or that failed:
 * every run leaves a trace on the maintenance website
 * @param {Object} params
 * @param {Object} params.site - Normalized site config
 * @param {string} params.date - YYYY-MM-DD
 * @param {"Unchanged"|"Error"} params.status
 * @param {string|null} [params.version] - Hugolify major version
 * @param {string} [params.error] - Error message (already redacted)
 * @returns {string}
 */
export function generateTraceReport({ site, date, status, version = null, error }) {
  const lines = ["## Status", ""];
  if (status === "Error") {
    lines.push("💥 Error", "", "```text", error ?? "Unknown error", "```");
  } else {
    lines.push("⏭️ No module update: the site is up to date");
  }
  if (version) lines.push("", `Hugolify: **${version}**`);

  return [generateDateSection(date, site.locale), `${lines.join("\n")}\n`].join("\n");
}

/**
 * Generates the full report (Markdown content and pull request body)
 * @param {Object} params
 * @param {Object} params.site - Normalized site config
 * @param {string} params.date - YYYY-MM-DD
 * @param {Object} params.comparison - Result of compareScreenshots
 * @param {Array} [params.updatedModules]
 * @param {string|null} [params.version] - Hugolify major version
 * @param {string|null} [params.prUrl]
 * @param {boolean} [params.merged]
 * @param {boolean} [params.includeScreenshots] - false for pull requests: images live on the maintenance site
 * @returns {string}
 */
export function generateFullReport({
  site,
  date,
  comparison,
  updatedModules = [],
  version = null,
  prUrl = null,
  merged = false,
  includeScreenshots = true,
}) {
  const report = [
    generateDateSection(date, site.locale),
    generateStatusSection({ site, date, comparison, version, includeImages: includeScreenshots }),
    generateModulesSection(updatedModules),
    generatePrSection(prUrl, merged),
    includeScreenshots ? generateScreenshotsSection(site, date) : "",
  ]
    .filter(Boolean)
    .join("\n");

  return report.length > MAX_PR_BODY_LENGTH ? `${report.slice(0, MAX_PR_BODY_LENGTH)}\n\n…(truncated)\n` : report;
}
