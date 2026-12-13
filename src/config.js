// config.js — shared constants
import os from "node:os";
import path from "node:path";

/** Folder (relative to the working directory) holding one sub-folder per group of site configs */
export const DATAS_DIR = "datas";

/** Where Markdown reports are written (Hugo content) */
export const CONTENT_DIR = path.join("content", "websites");

/** Where screenshots are written on disk, and the URL they are served from */
export const SCREENSHOTS_DIR = path.join("static", "images", "screenshots");
export const SCREENSHOTS_URL = "/images/screenshots";

/** Branches of the module updates in the sites: <prefix><date>-<timestamp> */
export const BRANCH_PREFIX = "mods-update-";

/** Viewports available for the `screenshots` option of a site */
export const DEVICES = Object.freeze({
  mobile: { width: 375, height: 812 },
  tablet: { width: 768, height: 1024 },
  laptop: { width: 1366, height: 768 },
});

/** Visual comparison tolerances */
export const COMPARE = Object.freeze({
  /** Share of different pixels (in %) above which a page is flagged */
  DIFF_THRESHOLD_PERCENT: 0.5,
  /** Per-pixel colour tolerance given to pixelmatch (0–1) */
  PIXEL_THRESHOLD: 0.1,
});

/** Package managers the bot can install a site's Node dependencies with */
export const PACKAGE_MANAGERS = Object.freeze(["npm", "pnpm", "yarn"]);

/** Cache of the bot: Hugo binaries are kept in <cache>/hugo/<version>/ */
export const CACHE_DIR =
  process.env.BOT_CACHE_DIR ||
  path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache"), "hugo-maintenance-bot");
