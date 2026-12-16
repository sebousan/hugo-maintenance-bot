// steps/updateModules.js — update of the site's Hugo modules
import path from "node:path";
import { run } from "../utils/exec.js";
import { pathExists, readFiles } from "../utils/file.js";
import { gitAuthEnv } from "../utils/git/git.js";
import { detectHugolifyStack, detectHugolifyVersion, diffGoMod } from "../utils/modules/gomod.js";
import { logger } from "../utils/logger.js";

/** Files of the module versions: the update changes them, the build before it restores them */
const MODULE_FILES = ["go.mod", "go.sum"];

/**
 * Updates the Hugo modules of the clone (hugo mod get -u, hugo mod tidy)
 * @param {{ bin: string }} hugo - See cloneSite
 * @param {{ tmpPath: string }} options
 * @returns {Promise<{ updatedModules: Array<{ path: string, before: string|null, after: string|null }>,
 *   version: string|null, stack: Object, updatedStack: Object, branchFiles: Record<string, string|null> }>}
 *   `stack`: Hugolify theme / admin versions and CSS framework of the branch (before the update);
 *   `updatedStack`: the same after the update (what a merged pull request puts on the branch);
 *   `branchFiles`: go.mod and go.sum of the branch, to build it as it was
 */
export async function updateModules(hugo, { tmpPath }) {
  if (!(await pathExists(path.join(tmpPath, "go.mod")))) {
    throw new Error("No go.mod file: not a Hugo project using modules");
  }
  const branchFiles = await readFiles(tmpPath, MODULE_FILES);

  // Hugo and Go only fetch modules here: they can use the git credentials
  logger.info("Updating Hugo modules…");
  const env = { ...process.env, ...gitAuthEnv() };
  await run(hugo.bin, ["mod", "get", "-u"], { cwd: tmpPath, env, stream: true });
  await run(hugo.bin, ["mod", "tidy"], { cwd: tmpPath, env, stream: true });

  const { "go.mod": goMod } = await readFiles(tmpPath, ["go.mod"]);
  const updatedModules = diffGoMod(branchFiles["go.mod"], goMod);
  if (updatedModules.length === 0) logger.info("No module version changed.");
  for (const { path: modulePath, before, after } of updatedModules) {
    logger.info(`${modulePath}: ${before ?? "∅"} → ${after ?? "∅"}`);
  }

  return {
    updatedModules,
    version: detectHugolifyVersion(goMod),
    stack: detectHugolifyStack(branchFiles["go.mod"]),
    updatedStack: detectHugolifyStack(goMod),
    branchFiles,
  };
}
