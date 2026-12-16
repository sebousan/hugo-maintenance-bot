// steps/mergePullRequest.js
import { setTimeout as sleep } from "node:timers/promises";
import { getOctokit, splitRepo } from "../utils/git/github.js";
import { logger } from "../utils/logger.js";

/** mergeable_state values meaning "ready to merge" */
const READY_STATES = new Set(["clean", "has_hooks"]);

/**
 * Waits until GitHub has computed the mergeability and the checks are green
 * @param {import("@octokit/rest").Octokit} octokit
 * @param {{ owner: string, repo: string, pull_number: number }} params
 * @param {{ attempts?: number, delayMs?: number }} [options]
 * @returns {Promise<"ready"|"merged"|"conflict"|"timeout">}
 */
async function waitUntilMergeable(octokit, params, { attempts = 30, delayMs = 2_000 } = {}) {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const { data: pr } = await octokit.rest.pulls.get(params);
      if (pr.merged) return "merged";
      if (pr.mergeable && READY_STATES.has(pr.mergeable_state)) return "ready";
      if (pr.mergeable_state === "dirty") return "conflict";
      logger.info(`PR #${params.pull_number} is "${pr.mergeable_state}", waiting… (${attempt}/${attempts})`);
    } catch (err) {
      logger.warn(`Could not read PR #${params.pull_number}: ${err.message}`);
    }
    await sleep(delayMs);
  }
  return "timeout";
}

/**
 * Merges a pull request once it is mergeable, then deletes its branch ("archive")
 * @param {Object} site - Normalized site config
 * @param {Object} options
 * @param {number} options.prNumber
 * @param {string} options.branchName
 * @param {"squash"|"merge"|"rebase"} [options.mergeMethod]
 * @returns {Promise<{ merged: boolean, sha?: string, reason?: string }>}
 */
export async function mergePullRequest(site, { prNumber, branchName, mergeMethod = "squash" }) {
  const octokit = getOctokit();
  const { owner, repo } = splitRepo(site.repository.repo);
  const params = { owner, repo, pull_number: prNumber };

  try {
    const state = await waitUntilMergeable(octokit, params);
    if (state === "merged") return { merged: true };
    if (state !== "ready") {
      logger.warn(`PR #${prNumber} left open: ${state}`);
      return { merged: false, reason: state };
    }

    const { data } = await octokit.rest.pulls.merge({
      ...params,
      merge_method: mergeMethod,
      commit_title: `chore: merge ${branchName} updates`,
      commit_message: `Automated merge of the maintenance updates from ${branchName}`,
    });
    logger.success(`PR #${prNumber} merged (${mergeMethod})`);

    try {
      await octokit.rest.git.deleteRef({ owner, repo, ref: `heads/${branchName}` });
      logger.success(`Branch ${branchName} deleted`);
    } catch (err) {
      logger.warn(`Failed to delete branch ${branchName}: ${err.message}`);
    }

    return { merged: true, sha: data.sha };
  } catch (err) {
    const hint = { 403: " (check the GitHub token permissions)", 405: " (merge not allowed)" }[err.status] ?? "";
    logger.error(`Failed to merge PR #${prNumber}: ${err.message}${hint}`);
    return { merged: false, reason: err.message };
  }
}
