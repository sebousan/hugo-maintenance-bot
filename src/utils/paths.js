// utils/paths.js
import path from "node:path";
import { CONTENT_DIR, SCREENSHOTS_DIR, SCREENSHOTS_URL } from "../config.js";

/**
 * File-safe slug of a page path: "/" → "home", "/services/" → "services", "/a/b/" → "a-b"
 * @param {string} pagePath
 * @returns {string}
 */
export function pageSlug(pagePath) {
  const slug = pagePath
    .split("/")
    .filter(Boolean)
    .join("-")
    .replace(/[^\p{L}\p{N}_-]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "home";
}

/**
 * Screenshot file name: <page>_<device>.png
 * @param {string} pagePath
 * @param {string} device
 * @returns {string}
 */
export const screenshotFileName = (pagePath, device) => `${pageSlug(pagePath)}_${device}.png`;

/**
 * Folder of the screenshots of a run: static/images/screenshots/<site>/<date>[/<type>]
 * @param {string} siteName
 * @param {string} date - YYYY-MM-DD
 * @param {"before"|"after"|"compare"} [type]
 * @returns {string}
 */
export const screenshotDir = (siteName, date, type = "") => path.join(SCREENSHOTS_DIR, siteName, date, type);

/**
 * Public URL of a screenshot
 * @returns {string}
 */
export const screenshotUrl = (siteName, date, type, pagePath, device) =>
  `${SCREENSHOTS_URL}/${siteName}/${date}/${type}/${screenshotFileName(pagePath, device)}`;

/**
 * Folder of the reports of a site: content/websites/<site>
 * @param {string} siteName
 * @returns {string}
 */
export const contentDir = (siteName) => path.join(CONTENT_DIR, siteName);
