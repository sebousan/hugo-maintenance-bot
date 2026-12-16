// utils/build/buildBefore.js — build of the branch as it was before the update
import path from "node:path";
import { run, safeEnv, summarizeStderr } from "../exec.js";
import { readFiles, writeFiles } from "../file.js";
import { logger } from "../logger.js";
import { withNodeModules } from "../packages/nodeModules.js";

/** Build of the branch before the update, inside the clone (untracked: never committed) */
const BEFORE_DIR = ".maintenance-before";

/**
 * Builds the branch as it was before the update (its go.mod and go.sum, its package files
 * and node_modules), the same way as after it: the "before" screenshots come from this
 * build, so that the comparison only shows what the update changed, not the differences
 * between production and a local build (redirects, CDN, analytics…).
 * The updated files are put back in any case.
 * @param {{ bin: string }} hugo
 * @param {Object} options
 * @param {string} options.tmpPath - Clone of the site
 * @param {{ files: Record<string, string|null>, nodeModules: string|null }} options.branch - Files of the
 *   branch (null: missing), and its node_modules when the packages were updated (see updatePackages)
 * @param {Record<string, string>} options.gitEnv - Environment with the git credentials
 * @param {Record<string, string>} options.buildEnv - Variables of the builds (PATH with Dart Sass)
 * @returns {Promise<string|null>} Folder of the build, null when the branch does not build
 */
export async function buildBefore(hugo, { tmpPath, branch, gitEnv, buildEnv }) {
  // Put back after this build: the updated files, and the build stats it rewrites
  const updated = await readFiles(tmpPath, [...Object.keys(branch.files), "hugo_stats.json"]);
  const destination = path.join(tmpPath, BEFORE_DIR);
  try {
    await writeFiles(tmpPath, branch.files);
    // The previous versions may not be downloaded yet: fetch them with the git
    // credentials (private modules), the build itself gets none
    await run(hugo.bin, ["mod", "graph"], { cwd: tmpPath, env: gitEnv });
    logger.info("Building the site before the update…");
    // Generated resources of its own: the build after the update starts from the clone's,
    // exactly as without this one
    const build = () =>
      run(hugo.bin, ["--gc", "--minify", "--destination", destination], {
        cwd: tmpPath,
        env: safeEnv({ ...buildEnv, HUGO_RESOURCEDIR: `${destination}-resources` }),
        stream: true,
      });
    if (branch.nodeModules) await withNodeModules(tmpPath, branch.nodeModules, build);
    else await build();
    return destination;
  } catch (err) {
    const cause = summarizeStderr(err.message) || err.message.split("\n")[0];
    logger.warn(`The branch does not build before the update (${cause}): "before" screenshots from the live site`);
    return null;
  } finally {
    await writeFiles(tmpPath, updated);
  }
}
