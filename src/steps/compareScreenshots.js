// steps/compareScreenshots.js
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { PNG } from "pngjs";
import { compareImages } from "../utils/compare/compareImages.js";
import { logger } from "../utils/logger.js";
import { screenshotDir, screenshotFileName } from "../utils/paths.js";

/** Reads a screenshot, null when it was not taken */
const readScreenshot = (file) => readFile(file).catch(() => null);

/**
 * Compares the before/after screenshots of one page on one device.
 * A screenshot missing on one side is a problem: the update broke the page, or
 * it could not be checked. Missing on both sides, the page is "unavailable":
 * no difference, but probably a page that does not exist (site config).
 * @param {Object} site
 * @param {string} date
 * @param {string} fileName
 * @param {string} compareDir
 * @returns {Promise<Object>}
 */
async function compareOne(site, date, fileName, compareDir) {
  const [before, after] = await Promise.all([
    readScreenshot(path.join(screenshotDir(site.name, date, "before"), fileName)),
    readScreenshot(path.join(screenshotDir(site.name, date, "after"), fileName)),
  ]);
  if (!before && !after) return { hasProblem: false, reason: "unavailable" };
  if (!before || !after) return { hasProblem: true, reason: "missing", side: before ? "after" : "before" };

  try {
    const { diff, ...result } = compareImages(before, after);
    if (result.hasProblem) await writeFile(path.join(compareDir, fileName), PNG.sync.write(diff));
    return {
      ...result,
      reason: result.hasProblem ? (result.sizeChanged ? "size" : "pixels") : null,
      hasDiffImage: result.hasProblem,
    };
  } catch (err) {
    return { hasProblem: true, reason: "error", error: err.message };
  }
}

/**
 * Compares before and after screenshots to detect visual differences
 * @param {Object} site - Normalized site config
 * @param {Object} options
 * @param {string} options.date - YYYY-MM-DD
 * @returns {Promise<{ status: "OK"|"Fail", diffPages: string[], unavailablePages: string[],
 *   timestamp: string, details: Object }>} unavailablePages: captured neither before nor after
 */
export async function compareScreenshots(site, { date }) {
  const compareDir = screenshotDir(site.name, date, "compare");
  await rm(compareDir, { recursive: true, force: true });
  await mkdir(compareDir, { recursive: true });

  const details = {};
  const diffPages = new Set();
  const unavailablePages = new Set();

  for (const pagePath of site.website.pages) {
    details[pagePath] = {};

    for (const device of site.screenshots) {
      const fileName = screenshotFileName(pagePath, device);
      const result = await compareOne(site, date, fileName, compareDir);
      details[pagePath][device] = result;

      const label = `${pagePath} (${device})`;
      if (result.reason === "unavailable") {
        unavailablePages.add(pagePath);
        logger.warn(`${label}: captured neither before nor after, check website.pages of ${site.file ?? site.name}`);
        continue;
      }
      if (!result.hasProblem) {
        logger.info(`${label}: ${result.diffPercent}% different`);
        continue;
      }
      diffPages.add(pagePath);
      if (result.reason === "missing") logger.warn(`${label}: screenshot missing ${result.side}`);
      else if (result.reason === "error") logger.error(`${label}: ${result.error}`);
      else logger.warn(`${label}: ${result.diffPercent}% different${result.sizeChanged ? " (size changed)" : ""}`);
    }
  }

  const result = {
    status: diffPages.size > 0 ? "Fail" : "OK",
    diffPages: [...diffPages],
    unavailablePages: [...unavailablePages],
    timestamp: new Date().toISOString(),
    details,
  };

  const resultPath = path.join(compareDir, "result.json");
  await writeFile(resultPath, JSON.stringify(result, null, 2));
  logger.success(`Comparison ${result.status}, result saved: ${resultPath}`);

  return result;
}
