// utils/report/markdownGenerator.js
import { CHECKS } from "../../checks/index.js";
import { SCREENSHOTS_URL } from "../../config.js";
import { LOCK_FILES } from "../packages/manager.js";
import { screenshotUrl } from "../paths.js";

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
      return result.side ? `no screenshot ${result.side} the update (capture failed)` : "screenshot missing (capture failed)";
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
  if (comparison.before === "build") lines.push("", "Compared with: the branch built before the update");
  else if (comparison.before === "live") {
    lines.push("", "Compared with: the live site (the branch did not build before the update)");
  }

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
 * Generates the interactions section: the regressions found by the checks
 * (see checks/index.js), then what their audits report
 * @param {Object} params
 * @param {Object} params.site
 * @param {string} params.date
 * @param {Object} params.comparison - With `interactions` (see compareInteractions)
 * @param {boolean} [params.includeImages] - Embed the screenshots attached to the problems
 * @param {ReadonlyArray<Object>} [params.checks]
 * @returns {string}
 */
export function generateInteractionsSection({ site, date, comparison, includeImages = true, checks = CHECKS }) {
  const interactions = comparison.interactions;
  if (!interactions) return "";

  const lines = ["## Interactions", ""];
  if (!interactions.checked) {
    lines.push("⚠️ Not tested: the pages could not be probed.");
    return `${lines.join("\n")}\n`;
  }

  const checked = checks.map((check) => check.label).join(", ");
  if (interactions.problems.length === 0) lines.push(`✅ No regression (${checked}).`);
  else {
    lines.push("❌ Regressions:", "");
    for (const problem of interactions.problems) {
      const subject = problem.key ? `${problem.label} « ${problem.key} »` : problem.label;
      lines.push(`- ${problem.page} (${problem.device}): ${subject} — ${problem.detail}`);
    }
    if (includeImages) {
      const url = (type, file) => `${SCREENSHOTS_URL}/${site.name}/${date}/${type}/${file}`;
      for (const problem of interactions.problems) {
        if (!problem.screenshots?.before) continue;
        const after = problem.screenshots.after ? `![After](${url("after", problem.screenshots.after)} "After")` : "—";
        lines.push(
          "",
          `### ${problem.label} « ${problem.key} », ${problem.page} (${problem.device})`,
          "",
          "| Before | After |",
          "|--------|-------|",
          `| ![Before](${url("before", problem.screenshots.before)} "Before") | ${after} |`
        );
      }
    }
  }
  if (interactions.skipped?.length) {
    lines.push("", `Not compared with the live site (another environment): ${interactions.skipped.join(", ")}.`);
  }

  for (const check of checks) {
    const audit = check.reportAudit?.(interactions.audits?.[check.id]) ?? [];
    if (audit.length) lines.push("", ...audit);
  }

  return `${lines.join("\n")}\n`;
}

/**
 * Generates the updated modules section: one row per module, version before and after,
 * and the link to its changes when known (see collectModuleChanges)
 * @param {Array<{ path: string, before: string|null, after: string|null, compareUrl?: string }>} [updatedModules]
 * @returns {string}
 */
export function generateModulesSection(updatedModules = []) {
  if (updatedModules.length === 0) return "## Updated modules\n\nNo modules updated.\n";

  const links = updatedModules.some((module) => module.compareUrl);
  const header = links ? "| Module | Before | After | Changes |\n| --- | --- | --- | --- |" : "| Module | Before | After |\n| --- | --- | --- |";
  const rows = updatedModules.map(({ path, before, after, compareUrl, breaking }) => {
    const row = `| \`${path}\` | ${before ?? "—"} | ${after ?? "—"} |`;
    if (!links) return row;
    return `${row} ${compareUrl ? `[diff](${compareUrl})` : ""}${breaking ? " ⚠️ breaking" : ""} |`;
  });
  return ["## Updated modules", "", header, ...rows, ""].join("\n");
}

/**
 * Generates the updated packages section: one row per direct dependency whose version
 * changed, linked to npm (empty when the site has no package.json)
 * @param {{ manager: string|null, updated: Array<{ name: string, before: string|null, after: string|null }>,
 *   changed: boolean, error: string|null }|null} [packages] - See updatePackages
 * @returns {string}
 */
export function generatePackagesSection(packages = null) {
  if (!packages?.manager) return "";

  const lines = ["## Updated packages", ""];
  if (packages.error) lines.push(`⚠️ Not updated: ${packages.error}`);
  else if (packages.updated.length > 0) {
    lines.push("| Package | Before | After |", "| --- | --- | --- |");
    for (const { name, before, after } of packages.updated) {
      lines.push(`| [\`${name}\`](https://www.npmjs.com/package/${name}) | ${before ?? "—"} | ${after ?? "—"} |`);
    }
  } else if (packages.changed) {
    lines.push(`Indirect dependencies only (\`${LOCK_FILES[packages.manager]}\`).`);
  } else lines.push("No packages updated.");

  return `${lines.join("\n")}\n`;
}

/**
 * Generates the section of the breaking changes announced by the release notes
 * of the updated modules (empty when none)
 * @param {Array<{ path: string, breaking?: Array<{ tag: string, url: string, lines: string[] }> }>} [updatedModules]
 * @returns {string}
 */
export function generateBreakingSection(updatedModules = []) {
  const modules = updatedModules.filter((module) => module.breaking?.length);
  if (modules.length === 0) return "";

  const lines = ["## ⚠️ Breaking changes", "", "Announced by the release notes of the updated modules:"];
  for (const { path, breaking } of modules) {
    lines.push("", `### \`${path}\``);
    for (const release of breaking) {
      lines.push("", `[${release.tag}](${release.url})`, "", ...release.lines.map((line) => `- ${line}`));
    }
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Generates the section of the pages captured neither before nor after the
 * update: not a difference, but a page that probably does not exist (empty when none)
 * @param {Object} site
 * @param {string[]} [unavailablePages]
 * @returns {string}
 */
export function generateUnavailableSection(site, unavailablePages = []) {
  if (unavailablePages.length === 0) return "";
  const pages = unavailablePages.map((pagePath) => `- ${pagePath}`);
  const config = site.file ? `\`website.pages\` of \`${site.file}\`` : "`website.pages` of the site config";
  return ["## ⚠️ Pages not checked", "", "Captured neither before nor after the update (missing page?):", "", ...pages, "", `Check ${config}.`, ""].join("\n");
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
 * Generates the short report of a run without update, or that failed:
 * every run leaves a trace on the maintenance website
 * @param {Object} params
 * @param {Object} params.site - Normalized site config
 * @param {string} params.date - YYYY-MM-DD
 * @param {"Unchanged"|"Error"|"Pending"} params.status
 * @param {string|null} [params.version] - Hugolify major version
 * @param {string} [params.error] - Error message (already redacted)
 * @param {string|null} [params.prUrl] - Pending: the pull request still open
 * @param {{ error: string|null }|null} [params.packages] - Unchanged: see updatePackages
 * @returns {string}
 */
export function generateTraceReport({ site, date, status, version = null, error, prUrl = null, packages = null }) {
  const lines = ["## Status", ""];
  if (status === "Error") {
    lines.push("💥 Error", "", "```text", error ?? "Unknown error", "```");
  } else if (status === "Pending") {
    lines.push(
      `⏳ Update postponed: the pull request of a previous update is still open${prUrl ? ` (${prUrl})` : ""}.`,
      "",
      "Merge or close it: the next run updates the modules and packages again."
    );
  } else if (packages?.error) {
    lines.push("⏭️ No module update", "", `⚠️ Packages not updated: ${packages.error}`);
  } else {
    lines.push("⏭️ No module or package update: the site is up to date");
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
 * @param {Object|null} [params.packages] - See updatePackages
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
  packages = null,
  version = null,
  prUrl = null,
  merged = false,
  includeScreenshots = true,
}) {
  const report = [
    generateDateSection(date, site.locale),
    generateStatusSection({ site, date, comparison, version, includeImages: includeScreenshots }),
    generateInteractionsSection({ site, date, comparison, includeImages: includeScreenshots }),
    generateUnavailableSection(site, comparison.unavailablePages),
    generateModulesSection(updatedModules),
    generatePackagesSection(packages),
    generateBreakingSection(updatedModules),
    generatePrSection(prUrl, merged),
    includeScreenshots ? generateScreenshotsSection(site, date) : "",
  ]
    .filter(Boolean)
    .join("\n");

  return report.length > MAX_PR_BODY_LENGTH ? `${report.slice(0, MAX_PR_BODY_LENGTH)}\n\n…(truncated)\n` : report;
}
