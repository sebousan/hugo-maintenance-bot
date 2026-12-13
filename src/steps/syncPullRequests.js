// steps/syncPullRequests.js
import { summarizeStderr } from "../utils/exec.js";
import { getOctokit } from "../utils/github.js";
import { logger } from "../utils/logger.js";
import { notify } from "../utils/notifiers/index.js";
import { commitAndPush } from "../utils/pushChanges.js";
import { listReports, parsePullRequestUrl, updateReport } from "../utils/reports.js";

/**
 * Reports of failed updates whose pull request is still awaited:
 * status Fail, a GitHub pull request, no resolution yet
 * @param {Array<{ data: Record<string, unknown> }>} reports - See listReports
 * @returns {Array<Object>} The same entries, with `pr` ({ owner, repo, number })
 */
export function pendingReports(reports) {
  return reports
    .map((report) => ({ ...report, pr: parsePullRequestUrl(report.data.pullRequest) }))
    .filter(({ data, pr }) => data.status === "Fail" && pr && !data.resolution);
}

/**
 * Follows up the pull requests left open by failed updates. One merged or
 * closed since the last follow-up is recorded in its report
 * (resolution: merged | closed, resolvedAt), pushed to the maintenance
 * repository, then notified.
 * @param {Object} [options]
 * @param {Array<Object>} [options.sites] - Site configs: titles and URLs of the notifications
 * @param {boolean} [options.dryRun] - Update the reports only: no commit, push or notification
 * @param {string} [options.root] - Folder of the reports (content/websites)
 * @param {Object} [options.octokit] - GitHub client (tests)
 * @returns {Promise<Array<Object>>} One result per pull request:
 *   { site, file, prUrl, status: "Open" | "Fixed" | "Closed" | "Error", resolvedAt?, error?, reportError? }
 */
export async function syncPullRequests({ sites = [], dryRun = false, root, octokit } = {}) {
  const pending = pendingReports(await listReports(root));
  if (pending.length === 0) {
    logger.info("No pull request of a failed update to follow up.");
    return [];
  }

  const client = octokit ?? getOctokit();
  const byName = new Map(sites.map((site) => [site.name, site]));
  const results = [];

  for (const { file, siteName, data, pr } of pending) {
    const site = byName.get(siteName) ?? { name: siteName, title: siteName };
    const result = { site, file, prUrl: data.pullRequest, number: pr.number, version: data.version ?? null };
    results.push(result);
    try {
      const { data: pull } = await client.rest.pulls.get({ owner: pr.owner, repo: pr.repo, pull_number: pr.number });
      if (pull.state !== "closed") {
        result.status = "Open";
        logger.info(`${siteName}: pull request #${pr.number} still open`);
        continue;
      }
      const resolution = pull.merged_at ? "merged" : "closed";
      result.status = pull.merged_at ? "Fixed" : "Closed";
      result.resolvedAt = pull.merged_at ?? pull.closed_at;
      await updateReport(file, { resolution, resolvedAt: result.resolvedAt });
      logger.success(`${siteName}: pull request #${pr.number} ${resolution}, ${file} updated`);
    } catch (err) {
      result.status = "Error";
      result.error = `Pull request #${pr.number} not followed up: ${err.message}`;
      logger.error(`${siteName}: ${result.error}`);
    }
  }

  const resolved = results.filter((result) => result.resolvedAt);
  if (resolved.length === 0 || dryRun) return results;

  try {
    const names = resolved.map((result) => `${result.site.name} #${result.number}`).join(", ");
    await commitAndPush(
      resolved.map((result) => result.file),
      `chore: follow up pull requests (${names})`,
      { label: "Reports" }
    );
  } catch (err) {
    // Nothing notified: the next follow-up finds these pull requests again
    for (const result of resolved) result.reportError = err.message;
    logger.error(`Reports not pushed: ${summarizeStderr(err.message) || err.message}`);
    return results;
  }

  for (const { site, status, prUrl, version } of resolved) {
    await notify({ site, status, prUrl, merged: status === "Fixed", version });
  }
  return results;
}
