// steps/updateModules.js
import { readFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { run, safeEnv } from "../utils/exec.js";
import { pathExists } from "../utils/file.js";
import { cloneUrl, gitAuthEnv } from "../utils/git.js";
import { detectHugolifyStack, detectHugolifyVersion, diffGoMod } from "../utils/gomod.js";
import { logger } from "../utils/logger.js";
import { resolveHugo } from "../utils/hugo.js";
import { differentMinor, readToolchain } from "../utils/toolchain.js";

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
async function detectPackageManager(site, cwd) {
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
async function installDependencies(site, cwd, attempts = 3) {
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

/**
 * Clones the site, updates its Hugo modules and, when a module version changed, builds it
 * @param {Object} site - Normalized site config
 * @param {Object} options
 * @param {string} options.tmpPath - Empty temporary folder to clone into
 * @param {boolean} [options.systemHugo] - Use the hugo of the PATH instead of the version pinned for the site
 * @returns {Promise<{ hasChanges: boolean, updatedModules: Array, version: string|null,
 *   toolchain: { hugo: string|null, go: string|null },
 *   stack: Object, updatedStack: Object, publicPath?: string }>}
 *   `stack`: Hugolify theme / admin versions and CSS framework of the branch (before the update);
 *   `updatedStack`: the same after the update (what a merged pull request puts on the branch)
 */
export async function updateModules(site, { tmpPath, systemHugo = false }) {
  const { repo, branch } = site.repository;
  const gitEnv = { ...process.env, ...gitAuthEnv() };

  logger.info(`Cloning ${repo}#${branch} into ${tmpPath}…`);
  await run("git", ["clone", "--depth=1", "--single-branch", "--branch", branch, "--", cloneUrl(repo), tmpPath], {
    env: gitEnv,
  });

  // Same Hugo as production (netlify.toml), so that the bot builds what Netlify builds
  const toolchain = await readToolchain(tmpPath);
  const hugo = await resolveHugo(toolchain.hugo, { systemHugo });
  const hugoMismatch = differentMinor(toolchain.hugo, hugo.version)
    ? `deployed with Hugo ${toolchain.hugo} (netlify.toml), built by the bot with Hugo ${hugo.version}`
    : null;
  if (hugoMismatch) logger.warn(`${site.name} is ${hugoMismatch}`);
  else logger.info(`Using Hugo ${hugo.version ?? "of the PATH"}${hugo.pinned ? " (netlify.toml)" : ""}`);

  const goModPath = path.join(tmpPath, "go.mod");
  if (!(await pathExists(goModPath))) throw new Error("No go.mod file: not a Hugo project using modules");
  const goModBefore = await readFile(goModPath, "utf8");

  // Hugo and Go only fetch modules here: they can use the git credentials
  logger.info("Updating Hugo modules…");
  await run(hugo.bin, ["mod", "get", "-u"], { cwd: tmpPath, env: gitEnv, stream: true });
  await run(hugo.bin, ["mod", "tidy"], { cwd: tmpPath, env: gitEnv, stream: true });

  const goModAfter = await readFile(goModPath, "utf8");
  const updatedModules = diffGoMod(goModBefore, goModAfter);
  const version = detectHugolifyVersion(goModAfter);
  const stack = detectHugolifyStack(goModBefore);
  const updatedStack = detectHugolifyStack(goModAfter);

  if (updatedModules.length === 0) {
    logger.info("No module version changed.");
    return { hasChanges: false, updatedModules, version, toolchain, stack, updatedStack };
  }
  for (const { path: modulePath, before, after } of updatedModules) {
    logger.info(`${modulePath}: ${before ?? "∅"} → ${after ?? "∅"}`);
  }

  if (await pathExists(path.join(tmpPath, "package.json"))) {
    try {
      await installDependencies(site, tmpPath);
    } catch (err) {
      logger.warn(`Dependencies not installed (${err.message}), trying to build anyway…`);
    }
  }

  // The build runs PostCSS & co. (third-party code): no secrets either
  logger.info("Building the site…");
  try {
    await run(hugo.bin, ["--gc", "--minify"], { cwd: tmpPath, env: safeEnv(), stream: true });
  } catch (err) {
    // The report of the failed run still shows the versions, and the likely cause
    throw Object.assign(new Error(hugoMismatch ? `${err.message} (site ${hugoMismatch})` : err.message), {
      report: { version, toolchain, stack },
    });
  }

  const publicPath = path.join(tmpPath, "public");
  if (!(await pathExists(publicPath))) throw new Error("Build failed: no public/ folder");

  logger.success(`Site built in ${publicPath}`);
  return { hasChanges: true, updatedModules, version, toolchain, stack, updatedStack, publicPath };
}
