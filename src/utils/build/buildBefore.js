// utils/build/buildBefore.js — build of the branch as it was before the update
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { run, safeEnv, summarizeStderr } from "../exec.js";
import { logger } from "../logger.js";

/** Build of the branch before the update, inside the clone (untracked: never committed) */
const BEFORE_DIR = ".maintenance-before";
/** Files of the module versions: restored to build the branch as it was */
const MODULE_FILES = ["go.mod", "go.sum"];

/**
 * Reads the module files of the clone
 * @param {string} cwd
 * @returns {Promise<Record<string, string|null>>} File → content, null when missing
 */
export async function readModuleFiles(cwd) {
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
export async function buildBefore(hugo, { tmpPath, moduleFiles, gitEnv, buildEnv }) {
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
