// steps/createPullRequest.js
import { getOctokit, splitRepo } from "../utils/git/github.js";
import { logger } from "../utils/logger.js";

/**
 * Creates the pull request of the module updates
 * @param {Object} site - Normalized site config
 * @param {Object} options
 * @param {string} options.date - YYYY-MM-DD
 * @param {string} options.branchName
 * @param {string} options.body - Markdown report
 * @returns {Promise<{ number: number, url: string }>}
 */
export async function createPullRequest(site, { date, branchName, body }) {
  const { owner, repo } = splitRepo(site.repository.repo);

  const { data: pr } = await getOctokit().rest.pulls.create({
    owner,
    repo,
    title: `chore: update Hugo modules (${date})`,
    head: branchName,
    base: site.repository.branch,
    body,
  });

  logger.success(`PR #${pr.number} created: ${pr.html_url}`);
  return { number: pr.number, url: pr.html_url };
}
