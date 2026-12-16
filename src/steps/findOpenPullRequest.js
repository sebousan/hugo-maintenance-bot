// steps/findOpenPullRequest.js
import { BRANCH_PREFIX } from "../config.js";
import { getOctokit, splitRepo } from "../utils/git/github.js";
import { logger } from "../utils/logger.js";

/**
 * Pull request of a previous module update still open on the site: a new
 * update would open a second one, conflicting with it (and with the fixes
 * pushed on its branch). Never throws: on an API error, the site is updated.
 * @param {Object} site - Normalized site config
 * @param {{ octokit?: Object }} [options] - GitHub client (tests)
 * @returns {Promise<{ number: number, url: string, createdAt: string } | null>}
 */
export async function findOpenPullRequest(site, { octokit } = {}) {
  const { owner, repo } = splitRepo(site.repository.repo);
  try {
    const { data: pulls } = await (octokit ?? getOctokit()).rest.pulls.list({
      owner,
      repo,
      state: "open",
      base: site.repository.branch,
      per_page: 100,
    });
    const pull = pulls
      .filter((candidate) => candidate.head?.ref?.startsWith(BRANCH_PREFIX))
      .sort((a, b) => a.number - b.number)[0];
    return pull ? { number: pull.number, url: pull.html_url, createdAt: pull.created_at } : null;
  } catch (err) {
    logger.warn(`Open pull requests of ${site.repository.repo} not checked: ${err.message}`);
    return null;
  }
}
