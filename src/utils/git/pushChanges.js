// utils/git/pushChanges.js
import { setTimeout as sleep } from "node:timers/promises";
import { run, summarizeStderr } from "../exec.js";
import { currentBranch, gitIdentityEnv } from "./git.js";
import { logger } from "../logger.js";

/**
 * Commits the given paths of the maintenance repository (the working directory)
 * and pushes them, rebasing on what was pushed in the meantime. Only these
 * paths are committed, whatever else is in the working tree.
 * @param {Array<string>} paths
 * @param {string} message - Commit message
 * @param {{ attempts?: number, label?: string }} [options] - label: what is pushed, for the log
 * @returns {Promise<boolean>} False when there was nothing to commit
 */
export async function commitAndPush(paths, message, { attempts = 3, label = "Changes" } = {}) {
  await run("git", ["add", "--all", "--", ...paths]);
  const staged = await run("git", ["diff", "--cached", "--name-only", "--", ...paths]);
  if (!staged) return false;

  // Committing, and rebasing (it rewrites the commit), need an identity: CI runners have none
  const identityEnv = { ...process.env, ...gitIdentityEnv() };
  await run("git", ["commit", "--no-verify", "--message", message, "--", ...paths], { env: identityEnv });

  const branch = await currentBranch();
  for (let attempt = 1; ; attempt++) {
    try {
      // Someone or another run may have pushed in the meantime
      await run("git", ["pull", "--rebase", "--autostash", "origin", branch], { env: identityEnv });
      await run("git", ["push", "origin", `HEAD:${branch}`]);
      logger.success(`${label} pushed to ${branch}`);
      return true;
    } catch (err) {
      // Never leave a rebase half done: it would block the next commits (other sites of the run)
      await run("git", ["rebase", "--abort"]).catch(() => {});
      if (attempt >= attempts) throw err;
      const cause = summarizeStderr(err.message) || err.message.split("\n")[0];
      logger.warn(`Push failed (${cause}), retrying…`);
      await sleep(attempt * 3_000);
    }
  }
}
