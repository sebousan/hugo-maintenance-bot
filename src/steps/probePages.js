// steps/probePages.js
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import { CHECKS } from "../checks/index.js";
import { DEVICES } from "../config.js";
import { logger } from "../utils/logger.js";
import { screenshotDir } from "../utils/paths.js";

/** Images and videos are not needed to test interactions */
const BLOCKED_RESOURCE_TYPES = new Set(["image", "media"]);

/** Stops animations so what a check opens is fully drawn; clicks stay enabled */
const NO_MOTION_CSS = `
  *, *::before, *::after {
    transition: none !important;
    animation: none !important;
  }
`;

/** Probe results of a run: static/images/screenshots/<site>/<date>/<type>/probe.json */
export const probeFile = (siteName, date, type) => path.join(screenshotDir(siteName, date, type), "probe.json");

/**
 * Runs the checks (see checks/index.js) on one page
 * @param {import("playwright").BrowserContext} context
 * @param {Object} params
 * @param {ReadonlyArray<Object>} params.checks
 * @param {Object} params.ctx - ProbeContext without url and reload
 * @param {string} params.url
 * @returns {Promise<Object>} { status, error?, [check.id]: data }
 */
async function probePage(context, { checks, ctx, url }) {
  const page = await context.newPage();
  const load = async () => {
    const response = await page.goto(url, { waitUntil: "load", timeout: 30_000 });
    await page.addStyleTag({ content: NO_MOTION_CSS });
    await page.waitForTimeout(500); // let scripts settle
    return response;
  };

  const states = new Map(checks.map((check) => [check, check.setup?.(page, ctx)]));
  const result = {};
  try {
    const response = await load();
    result.status = response?.status() ?? null;
    const pageCtx = { ...ctx, url: page.url(), reload: load };
    for (const check of checks) {
      try {
        result[check.id] = await check.probe(page, pageCtx, states.get(check));
      } catch (err) {
        result[check.id] = null;
        logger.error(`[${ctx.type}] Check ${check.id} of ${ctx.pagePath} (${ctx.device}) failed: ${err.message.split("\n")[0]}`);
      }
    }
  } catch (err) {
    result.error = err.message.split("\n")[0];
    logger.error(`[${ctx.type}] Probe of ${ctx.pagePath} (${ctx.device}) failed: ${result.error}`);
  } finally {
    await page.close();
  }
  return result;
}

/**
 * Tests what a static screenshot cannot see, on every page and device, with the
 * checks of checks/index.js (menus, JavaScript errors, forms…).
 * Results are written to probe.json next to the screenshots of the same run.
 * @param {Object} site - Normalized site config
 * @param {Object} options
 * @param {"before"|"after"} options.type
 * @param {string} options.date - YYYY-MM-DD
 * @param {string} options.baseUrl - Local server URL, or the live site for "before"
 * @param {ReadonlyArray<Object>} [options.checks]
 * @returns {Promise<Object>} { [pagePath]: { [device]: { status, error?, [check.id]: data } } }
 */
export async function probePages(site, { type, date, baseUrl, checks = CHECKS }) {
  const outDir = screenshotDir(site.name, date, type);
  await mkdir(outDir, { recursive: true });

  const root = baseUrl.replace(/\/+$/, "");
  const origin = new URL(root).origin;
  const results = {};
  const browser = await chromium.launch();

  try {
    for (const device of site.screenshots) {
      const context = await browser.newContext({ viewport: DEVICES[device], reducedMotion: "reduce", serviceWorkers: "block" });
      await context.route("**/*", (route) =>
        BLOCKED_RESOURCE_TYPES.has(route.request().resourceType()) ? route.abort() : route.continue()
      );

      for (const pagePath of site.website.pages) {
        const ctx = { type, pagePath, device, origin, outDir };
        const result = await probePage(context, { checks, ctx, url: `${root}${pagePath}` });
        (results[pagePath] ??= {})[device] = result;
        const counts = checks.map((check) => `${check.id}: ${Array.isArray(result[check.id]) ? result[check.id].length : "—"}`);
        logger.info(`[${type}] ${pagePath} (${device}) probed — ${counts.join(", ")}`);
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }

  await writeFile(probeFile(site.name, date, type), JSON.stringify(results, null, 2));
  return results;
}
