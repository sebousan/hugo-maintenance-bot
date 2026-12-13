// steps/createScreenshots.js
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import { DEVICES } from "../config.js";
import { logger } from "../utils/logger.js";
import { screenshotDir, screenshotFileName } from "../utils/paths.js";

/** Images and videos are hidden anyway: no need to download them */
const BLOCKED_RESOURCE_TYPES = new Set(["image", "media"]);

/** Neutralizes what moves or loads lazily, to avoid false positives in the comparison */
const STABILIZE_CSS = `
  *, *::before, *::after {
    transition: none !important;
    animation: none !important;
    caret-color: transparent !important;
  }
  [data-anim] {
    opacity: 1 !important;
    transform: none !important;
  }
  a, button, [role="button"] { pointer-events: none !important; }
  img, video, iframe, canvas {
    visibility: hidden !important;
  }
`;

/**
 * Takes full-page screenshots of every page of a site, for each of its devices
 * @param {Object} site - Normalized site config
 * @param {Object} options
 * @param {"before"|"after"} options.type
 * @param {string} options.date - YYYY-MM-DD
 * @param {string} options.baseUrl - Production URL ("before") or local server URL ("after")
 * @returns {Promise<string[]>} Captures that failed ("<page> (<device>)")
 */
export async function createScreenshots(site, { type, date, baseUrl }) {
  const outDir = screenshotDir(site.name, date, type);
  await rm(outDir, { recursive: true, force: true }); // never compare against a stale file of a previous run
  await mkdir(outDir, { recursive: true });

  const root = baseUrl.replace(/\/+$/, "");
  const failures = [];
  const browser = await chromium.launch();

  try {
    for (const device of site.screenshots) {
      // One context per device, reused for every page
      const context = await browser.newContext({
        viewport: DEVICES[device],
        reducedMotion: "reduce",
        serviceWorkers: "block",
      });
      await context.route("**/*", (route) =>
        BLOCKED_RESOURCE_TYPES.has(route.request().resourceType()) ? route.abort() : route.continue()
      );
      const page = await context.newPage();

      for (const pagePath of site.website.pages) {
        const label = `${pagePath} (${device})`;
        try {
          const response = await page.goto(`${root}${pagePath}`, { waitUntil: "load", timeout: 30_000 });
          if (response && !response.ok()) throw new Error(`HTTP ${response.status()}`);

          await page.addStyleTag({ content: STABILIZE_CSS });
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(500); // let scripts settle (sliders, sticky headers…)

          const file = path.join(outDir, screenshotFileName(pagePath, device));
          await page.screenshot({ path: file, fullPage: true, animations: "disabled" });
          logger.success(`[${type}] ${label} → ${file}`);
        } catch (err) {
          failures.push(label);
          logger.error(`[${type}] Failed to capture ${label}: ${err.message}`);
        }
      }

      await context.close();
    }
  } finally {
    await browser.close();
  }

  return failures;
}
