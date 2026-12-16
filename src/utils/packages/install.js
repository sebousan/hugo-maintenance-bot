// utils/packages/install.js — install and update of a site's Node dependencies
import { setTimeout as sleep } from "node:timers/promises";
import { run, safeEnv } from "../exec.js";
import { logger } from "../logger.js";
import { COMMANDS } from "./manager.js";

const LABELS = { install: "Installing", upgrade: "Updating" };

/**
 * Runs a command of the package manager, retrying (the registry sometimes fails).
 * Secrets are stripped from the environment: install scripts are third-party code.
 * @param {"npm"|"pnpm"|"yarn"} manager
 * @param {"install"|"upgrade"} action
 * @param {string} cwd
 * @param {number} attempts
 * @returns {Promise<void>}
 */
async function runPackageManager(manager, action, cwd, attempts) {
  const [command, args] = COMMANDS[manager][action];

  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      logger.info(`${LABELS[action]} dependencies with ${manager} (attempt ${attempt}/${attempts})…`);
      await run(command, args, { cwd, env: safeEnv(), stream: true });
      return;
    } catch (err) {
      if (attempt === attempts) throw err;
      logger.warn(`${err.message}, retrying in ${attempt * 5}s…`);
      await sleep(attempt * 5_000);
    }
  }
}

/**
 * Installs the locked versions of the site's dependencies
 * @param {"npm"|"pnpm"|"yarn"} manager
 * @param {string} cwd
 * @param {number} [attempts]
 * @returns {Promise<void>}
 */
export function installDependencies(manager, cwd, attempts = 3) {
  return runPackageManager(manager, "install", cwd, attempts);
}

/**
 * Updates the site's dependencies within the ranges of its package.json
 * (yarn upgrade, npm update, pnpm update): the lock file changes
 * @param {"npm"|"pnpm"|"yarn"} manager
 * @param {string} cwd
 * @param {number} [attempts]
 * @returns {Promise<void>}
 */
export function upgradeDependencies(manager, cwd, attempts = 3) {
  return runPackageManager(manager, "upgrade", cwd, attempts);
}
