// steps/updateModules.js — clone, update the modules, build before and after the update
import { readFile } from "node:fs/promises";
import path from "node:path";
import { buildBefore, readModuleFiles } from "../utils/build/buildBefore.js";
import { installDependencies } from "../utils/build/dependencies.js";
import { run, safeEnv } from "../utils/exec.js";
import { pathExists } from "../utils/file.js";
import { cloneUrl, gitAuthEnv } from "../utils/git/git.js";
import { detectHugolifyStack, detectHugolifyVersion, diffGoMod } from "../utils/modules/gomod.js";
import { logger } from "../utils/logger.js";
import { resolveHugo } from "../utils/toolchain/hugo.js";
import { resolveDartSass } from "../utils/toolchain/sass.js";
import { differentMinor, readToolchain } from "../utils/toolchain/toolchain.js";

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
