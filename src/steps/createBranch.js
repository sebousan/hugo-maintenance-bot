// steps/createBranch.js
import { BRANCH_PREFIX } from "../config.js";
import { run } from "../utils/exec.js";
import { gitAuthEnv, gitIdentityEnv } from "../utils/git/git.js";
import { logger } from "../utils/logger.js";

/**
 * Commits the module and package updates on a new branch and pushes it to GitHub
 * @param {Object} site - Normalized site config
 * @param {Object} options
 * @param {string} options.tmpPath - Clone of the site
 * @param {string} options.date - YYYY-MM-DD
 * @param {string} [options.subject] - What was updated (see updateSubject)
 * @returns {Promise<string>} Branch name
 */
export async function createBranch(site, { tmpPath, date, subject = "Hugo modules" }) {
  const branchName = `${BRANCH_PREFIX}${date}-${Date.now()}`;
  const cwd = tmpPath;

  logger.info(`Creating branch ${branchName}…`);
  await run("git", ["switch", "--create", branchName], { cwd });

  // Tracked files only (go.mod, go.sum, hugo_stats.json, lock files…): build outputs are never committed
  await run("git", ["add", "--update"], { cwd });

  // --no-verify: git hooks of the cloned repository (husky…) are not run by the bot
  await run("git", ["commit", "--no-verify", "--message", `chore: update ${subject} (${date})`], {
    cwd,
    env: { ...process.env, ...gitIdentityEnv() },
  });
  await run("git", ["push", "--no-verify", "origin", `HEAD:refs/heads/${branchName}`], {
    cwd,
    env: { ...process.env, ...gitAuthEnv() },
  });

  logger.success(`Branch ${branchName} pushed to ${site.repository.repo}`);
  return branchName;
}
