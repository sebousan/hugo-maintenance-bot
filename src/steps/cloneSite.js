// steps/cloneSite.js — clone of the site, with the Hugo it is deployed with
import { run } from "../utils/exec.js";
import { cloneUrl, gitAuthEnv } from "../utils/git/git.js";
import { logger } from "../utils/logger.js";
import { resolveHugo } from "../utils/toolchain/hugo.js";
import { differentMinor, readToolchain } from "../utils/toolchain/toolchain.js";

/**
 * Clones the branch of the site and resolves the Hugo it is deployed with (netlify.toml),
 * so that the bot builds what Netlify builds
 * @param {Object} site - Normalized site config
 * @param {Object} options
 * @param {string} options.tmpPath - Empty temporary folder to clone into
 * @param {boolean} [options.systemHugo] - Use the hugo of the PATH instead of the version pinned for the site
 * @returns {Promise<{ hugo: { bin: string, version: string|null, pinned: boolean },
 *   toolchain: { hugo: string|null, go: string|null, sass: string|null }, hugoMismatch: string|null }>}
 *   `hugoMismatch`: why the build may differ from production, when Hugo is not the deployed minor version
 */
export async function cloneSite(site, { tmpPath, systemHugo = false }) {
  const { repo, branch } = site.repository;

  logger.info(`Cloning ${repo}#${branch} into ${tmpPath}…`);
  await run("git", ["clone", "--depth=1", "--single-branch", "--branch", branch, "--", cloneUrl(repo), tmpPath], {
    env: { ...process.env, ...gitAuthEnv() },
  });

  const toolchain = await readToolchain(tmpPath);
  const hugo = await resolveHugo(toolchain.hugo, { systemHugo });
  const hugoMismatch = differentMinor(toolchain.hugo, hugo.version)
    ? `deployed with Hugo ${toolchain.hugo} (netlify.toml), built by the bot with Hugo ${hugo.version}`
    : null;
  if (hugoMismatch) logger.warn(`${site.name} is ${hugoMismatch}`);
  else logger.info(`Using Hugo ${hugo.version ?? "of the PATH"}${hugo.pinned ? " (netlify.toml)" : ""}`);

  return { hugo, toolchain, hugoMismatch };
}
