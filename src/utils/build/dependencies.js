// utils/build/dependencies.js — Node dependencies of the site
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { run, safeEnv } from "../exec.js";
import { pathExists } from "../file.js";
import { logger } from "../logger.js";

const INSTALL_COMMANDS = {
  npm: ["npm", ["install", "--no-audit", "--no-fund"]],
  pnpm: ["pnpm", ["install"]],
  yarn: ["yarn", ["install"]],
};

/**
 * Package manager from the site config, or guessed from the lock file
 * @param {Object} site
 * @param {string} cwd
 * @returns {Promise<"npm"|"pnpm"|"yarn">}
 */
export async function detectPackageManager(site, cwd) {
  if (site.packageManager) return site.packageManager;
  if (await pathExists(path.join(cwd, "pnpm-lock.yaml"))) return "pnpm";
  if (await pathExists(path.join(cwd, "package-lock.json"))) return "npm";
  return "yarn";
}

/**
 * Installs the site's Node dependencies, retrying (the registry sometimes fails).
 * Secrets are stripped from the environment: install scripts are third-party code.
 * @param {Object} site
 * @param {string} cwd
 * @param {number} [attempts]
 * @returns {Promise<void>}
 */
export async function installDependencies(site, cwd, attempts = 3) {
  const manager = await detectPackageManager(site, cwd);
  const [command, args] = INSTALL_COMMANDS[manager];

  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      logger.info(`Installing dependencies with ${manager} (attempt ${attempt}/${attempts})…`);
      await run(command, args, { cwd, env: safeEnv(), stream: true });
      return;
    } catch (err) {
      if (attempt === attempts) throw err;
      logger.warn(`${err.message}, retrying in ${attempt * 5}s…`);
      await sleep(attempt * 5_000);
    }
  }
}
