// steps/buildSite.js — builds of the site, before and after the update
import path from "node:path";
import { buildBefore } from "../utils/build/buildBefore.js";
import { run, safeEnv } from "../utils/exec.js";
import { pathExists } from "../utils/file.js";
import { gitAuthEnv } from "../utils/git/git.js";
import { logger } from "../utils/logger.js";
import { resolveDartSass } from "../utils/toolchain/sass.js";

/**
 * Builds the branch as it was (before the update), then the updated clone, both with
 * the Hugo and the Dart Sass the site is deployed with
 * @param {{ bin: string }} hugo - See cloneSite
 * @param {Object} options
 * @param {string} options.tmpPath - Clone of the site
 * @param {{ sass: string|null }} options.toolchain - Versions of netlify.toml
 * @param {string|null} [options.hugoMismatch] - See cloneSite: the likely cause of a failed build
 * @param {{ files: Record<string, string|null>, nodeModules: string|null }} options.branch - See buildBefore
 * @returns {Promise<{ publicPath: string, beforePath: string|null }>}
 *   `beforePath`: build of the branch before the update, null when it does not build
 */
export async function buildSite(hugo, { tmpPath, toolchain, hugoMismatch = null, branch }) {
  // Same Dart Sass as production too: Hugo compiles Sass with the sass of the PATH
  const sassDir = await resolveDartSass(toolchain.sass);
  if (sassDir) logger.info(`Using Dart Sass ${toolchain.sass} (netlify.toml)`);
  const buildEnv = sassDir ? { PATH: [sassDir, process.env.PATH].filter(Boolean).join(path.delimiter) } : {};
  const gitEnv = { ...process.env, ...gitAuthEnv() };

  const beforePath = await buildBefore(hugo, { tmpPath, branch, gitEnv, buildEnv });

  // The build runs PostCSS & co. (third-party code): no secrets
  logger.info("Building the site…");
  try {
    await run(hugo.bin, ["--gc", "--minify"], { cwd: tmpPath, env: safeEnv(buildEnv), stream: true });
  } catch (err) {
    throw new Error(hugoMismatch ? `${err.message} (site ${hugoMismatch})` : err.message);
  }

  const publicPath = path.join(tmpPath, "public");
  if (!(await pathExists(publicPath))) throw new Error("Build failed: no public/ folder");

  logger.success(`Site built in ${publicPath}`);
  return { publicPath, beforePath };
}
