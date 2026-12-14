// steps/updateModules.js
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { run, safeEnv, summarizeStderr } from "../utils/exec.js";
import { pathExists } from "../utils/file.js";
import { cloneUrl, gitAuthEnv } from "../utils/git.js";
import { detectHugolifyStack, detectHugolifyVersion, diffGoMod } from "../utils/gomod.js";
import { logger } from "../utils/logger.js";
import { resolveHugo } from "../utils/hugo.js";
import { resolveDartSass } from "../utils/sass.js";
import { differentMinor, readToolchain } from "../utils/toolchain.js";

/** Build of the branch before the update, inside the clone (untracked: never committed) */
const BEFORE_DIR = ".maintenance-before";
/** Files of the module versions: restored to build the branch as it was */
const MODULE_FILES = ["go.mod", "go.sum"];

/**
 * Reads the module files of the clone
 * @param {string} cwd
 * @returns {Promise<Record<string, string|null>>} File → content, null when missing
 */
async function readModuleFiles(cwd) {
  const entries = await Promise.all(
    MODULE_FILES.map(async (name) => [name, await readFile(path.join(cwd, name), "utf8").catch(() => null)])
  );
  return Object.fromEntries(entries);
}

/**
 * Writes the module files of the clone back (a null content removes the file)
 * @param {string} cwd
 * @param {Record<string, string|null>} files
 * @returns {Promise<void>}
 */
async function writeModuleFiles(cwd, files) {
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(cwd, name);
    if (content === null) await rm(file, { force: true });
    else await writeFile(file, content);
  }
}

/**
 * Builds the branch as it was before the update (its go.mod and go.sum),
 * the same way as after it: the "before" screenshots come from this build, so
 * that the comparison only shows what the modules changed, not the differences
 * between production and a local build (redirects, CDN, analytics…).
 * The updated module files are put back in any case.
 * @param {{ bin: string }} hugo
 * @param {Object} options
 * @param {string} options.tmpPath - Clone of the site
 * @param {Record<string, string|null>} options.moduleFiles - Module files before the update
 * @param {Record<string, string>} options.gitEnv - Environment with the git credentials
 * @param {Record<string, string>} options.buildEnv - Variables of the builds (PATH with Dart Sass)
 * @returns {Promise<string|null>} Folder of the build, null when the branch does not build
 */
async function buildBefore(hugo, { tmpPath, moduleFiles, gitEnv, buildEnv }) {
  // Put back after this build: the updated module files, and the build stats it rewrites
  const stats = path.join(tmpPath, "hugo_stats.json");
  const updated = {
    ...(await readModuleFiles(tmpPath)),
    "hugo_stats.json": await readFile(stats, "utf8").catch(() => null),
  };
  const destination = path.join(tmpPath, BEFORE_DIR);
  try {
    await writeModuleFiles(tmpPath, moduleFiles);
    // The previous versions may not be downloaded yet: fetch them with the git
    // credentials (private modules), the build itself gets none
    await run(hugo.bin, ["mod", "graph"], { cwd: tmpPath, env: gitEnv });
    logger.info("Building the site before the update…");
    // Generated resources of its own: the build after the update starts from the clone's,
    // exactly as without this one
    await run(hugo.bin, ["--gc", "--minify", "--destination", destination], {
      cwd: tmpPath,
      env: safeEnv({ ...buildEnv, HUGO_RESOURCEDIR: `${destination}-resources` }),
      stream: true,
    });
    return destination;
  } catch (err) {
    const cause = summarizeStderr(err.message) || err.message.split("\n")[0];
    logger.warn(`The branch does not build before the update (${cause}): "before" screenshots from the live site`);
    return null;
  } finally {
    await writeModuleFiles(tmpPath, updated);
  }
}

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
 *   toolchain: { hugo: string|null, go: string|null, sass: string|null },
 *   stack: Object, updatedStack: Object, publicPath?: string, beforePath?: string|null }>}
 *   `stack`: Hugolify theme / admin versions and CSS framework of the branch (before the update);
 *   `updatedStack`: the same after the update (what a merged pull request puts on the branch);
 *   `beforePath`: build of the branch before the update, null when it does not build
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
  const moduleFiles = await readModuleFiles(tmpPath);
  const goModBefore = moduleFiles["go.mod"];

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

  // Same Dart Sass as production too: Hugo compiles Sass with the sass of the PATH
  const sassDir = await resolveDartSass(toolchain.sass);
  if (sassDir) logger.info(`Using Dart Sass ${toolchain.sass} (netlify.toml)`);
  const buildEnv = sassDir ? { PATH: [sassDir, process.env.PATH].filter(Boolean).join(path.delimiter) } : {};

  const beforePath = await buildBefore(hugo, { tmpPath, moduleFiles, gitEnv, buildEnv });

  // The build runs PostCSS & co. (third-party code): no secrets either
  logger.info("Building the site…");
  try {
    await run(hugo.bin, ["--gc", "--minify"], { cwd: tmpPath, env: safeEnv(buildEnv), stream: true });
  } catch (err) {
    // The report of the failed run still shows the versions, and the likely cause
    throw Object.assign(new Error(hugoMismatch ? `${err.message} (site ${hugoMismatch})` : err.message), {
      report: { version, toolchain, stack },
    });
  }

  const publicPath = path.join(tmpPath, "public");
  if (!(await pathExists(publicPath))) throw new Error("Build failed: no public/ folder");

  logger.success(`Site built in ${publicPath}`);
  return { hasChanges: true, updatedModules, version, toolchain, stack, updatedStack, publicPath, beforePath };
}
