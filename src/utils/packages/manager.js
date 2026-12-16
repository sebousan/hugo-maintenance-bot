// utils/packages/manager.js — package manager of a site: detection, commands, files
import path from "node:path";
import { pathExists } from "../file.js";

/** Lock file of each package manager */
export const LOCK_FILES = Object.freeze({
  npm: "package-lock.json",
  pnpm: "pnpm-lock.yaml",
  yarn: "yarn.lock",
});

/**
 * Commands of each package manager: `install` the locked versions, `upgrade` them
 * within the ranges of the package.json (never a new major version of a `^` range)
 */
export const COMMANDS = Object.freeze({
  npm: { install: ["npm", ["install", "--no-audit", "--no-fund"]], upgrade: ["npm", ["update", "--no-audit", "--no-fund"]] },
  pnpm: { install: ["pnpm", ["install"]], upgrade: ["pnpm", ["update"]] },
  yarn: { install: ["yarn", ["install"]], upgrade: ["yarn", ["upgrade"]] },
});

/** Files holding the versions of the dependencies: the update changes them, the build before it restores them */
export const PACKAGE_FILES = Object.freeze(["package.json", ...Object.values(LOCK_FILES), "npm-shrinkwrap.json"]);

/**
 * Package manager from the site config, or guessed from the lock file
 * @param {Object} site
 * @param {string} cwd
 * @returns {Promise<"npm"|"pnpm"|"yarn">}
 */
export async function detectPackageManager(site, cwd) {
  if (site.packageManager) return site.packageManager;
  if (await pathExists(path.join(cwd, LOCK_FILES.pnpm))) return "pnpm";
  if (await pathExists(path.join(cwd, LOCK_FILES.npm))) return "npm";
  return "yarn";
}
