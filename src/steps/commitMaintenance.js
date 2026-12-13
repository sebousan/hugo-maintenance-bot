// steps/commitMaintenance.js
import { setTimeout as sleep } from "node:timers/promises";
import { run, summarizeStderr } from "../utils/exec.js";
import { pathExists } from "../utils/file.js";
import { currentBranch, gitIdentityEnv } from "../utils/git.js";
import { logger } from "../utils/logger.js";
import { contentDir, screenshotDir } from "../utils/paths.js";

/**
 * Commits and pushes the screenshots and the report of a site to the
 * maintenance repository (the working directory). Only these paths are
 * committed, whatever else is in the working tree.
 * @param {Object} site - Normalized site config
 * @param {string} date - YYYY-MM-DD
 * @param {{ attempts?: number }} [options]
 * @returns {Promise<boolean>} True when something was pushed
 */
export async function commitMaintenance(site, date, { attempts = 3 } = {}) {
  const candidates = [screenshotDir(site.name, date), contentDir(site.name)];
  const paths = [];
  for (const candidate of candidates) if (await pathExists(candidate)) paths.push(candidate);
  if (paths.length === 0) return false;

  await run("git", ["add", "--all", "--", ...paths]);
  const staged = await run("git", ["diff", "--cached", "--name-only", "--", ...paths]);
  if (!staged) {
    logger.info(`Nothing to commit for ${site.name}.`);
    return false;
  }

  await run(
    "git",
    ["commit", "--no-verify", "--message", `chore: maintenance report for ${site.name} (${date})`, "--", ...paths],
    { env: { ...process.env, ...gitIdentityEnv() } }
  );

  const branch = await currentBranch();
  // Rebasing rewrites the commit: it needs the committer identity too (CI runners have none)
  const identityEnv = { ...process.env, ...gitIdentityEnv() };
  for (let attempt = 1; ; attempt++) {
    try {
      // Someone or another run may have pushed in the meantime
      await run("git", ["pull", "--rebase", "--autostash", "origin", branch], { env: identityEnv });
      await run("git", ["push", "origin", `HEAD:${branch}`]);
      logger.success(`Screenshots and report pushed to ${branch}`);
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
