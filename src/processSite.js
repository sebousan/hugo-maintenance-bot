// processSite.js
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildSite } from "./steps/buildSite.js";
import { cleanupTempDir } from "./steps/cleanupTempDir.js";
import { cloneSite } from "./steps/cloneSite.js";
import { commitMaintenance } from "./steps/commitMaintenance.js";
import { compareInteractions } from "./steps/compareInteractions.js";
import { compareScreenshots } from "./steps/compareScreenshots.js";
import { createBranch } from "./steps/createBranch.js";
import { createContent } from "./steps/createContent.js";
import { createPullRequest } from "./steps/createPullRequest.js";
import { createScreenshots } from "./steps/createScreenshots.js";
import { findOpenPullRequest } from "./steps/findOpenPullRequest.js";
import { mergePullRequest } from "./steps/mergePullRequest.js";
import { probePages } from "./steps/probePages.js";
import { recordTrace } from "./steps/recordTrace.js";
import { updateModules } from "./steps/updateModules.js";
import { updatePackages } from "./steps/updatePackages.js";
import { summarizeStderr } from "./utils/exec.js";
import { getOctokit } from "./utils/git/github.js";
import { logger } from "./utils/logger.js";
import { generateFullReport } from "./utils/report/markdownGenerator.js";
import { updateSubject } from "./utils/report/subject.js";
import { notify } from "./utils/notifiers/index.js";
import { collectModuleChanges } from "./utils/modules/releaseNotes.js";
import { startStaticServer } from "./utils/staticServer.js";

/**
 * Warns when the `version` of the YAML config does not match the go.mod
 * @param {Object} site
 * @param {string|null} detected - Version found in go.mod
 */
function checkVersion(site, detected) {
  if (!detected) return;
  if (!site.version) logger.info(`Hugolify ${detected} detected: add "version: ${detected}" to ${site.file}`);
  else if (site.version !== detected) {
    logger.warn(`${site.file} says "version: ${site.version}" but go.mod uses Hugolify ${detected}: update the YAML`);
  }
}

/**
 * Screenshots a local build and probes its interactions (menus, JavaScript
 * errors, forms), served on a temporary local server
 * @param {Object} site
 * @param {string} date
 * @param {string} publicPath
 * @param {"before"|"after"} type
 */
async function screenshotLocalBuild(site, date, publicPath, type) {
  const server = await startStaticServer(publicPath);
  try {
    await createScreenshots(site, { type, date, baseUrl: server.url });
    await probePages(site, { type, date, baseUrl: server.url });
  } finally {
    await server.close();
  }
}

/**
 * Postpones the update of a site whose previous update is still under review:
 * a second pull request would conflict with it, and with the fixes pushed on it.
 * In a dry run, the site is processed anyway.
 * @param {Object} site
 * @param {{ date: string, dryRun: boolean }} options
 * @returns {Promise<Object|null>} The "Pending" result, or null to go on
 */
async function postponeIfPending(site, { date, dryRun }) {
  const open = await findOpenPullRequest(site);
  if (!open) return null;
  if (dryRun) {
    logger.info(`Pull request #${open.number} of a previous update still open: processed anyway (dry run)`);
    return null;
  }
  logger.warn(`Pull request #${open.number} of a previous update still open (${open.url}): update postponed`);
  const result = { site, status: "Pending", version: site.version ?? null, prUrl: open.url };
  await recordTrace(result, { date, dryRun });
  return result;
}

/**
 * Runs the whole maintenance of one site
 * @param {Object} site - Normalized site config
 * @param {{ date: string, dryRun?: boolean, systemHugo?: boolean }} options
 * @returns {Promise<Object>} Result: { site, status, version, updatedModules, packages, diffPages, prUrl, merged }
 */
export async function processSite(site, { date, dryRun = false, systemHugo = false }) {
  const pending = await postponeIfPending(site, { date, dryRun });
  if (pending) return pending;

  const tmpPath = await mkdtemp(path.join(os.tmpdir(), `${site.name}-${Date.now()}-`));
  // Versions found so far: the report of a failed run still shows them (see index.js)
  const known = {};

  try {
    // 1. Clone, update the modules and the packages
    const { hugo, toolchain, hugoMismatch } = await cloneSite(site, { tmpPath, systemHugo });
    known.toolchain = toolchain;
    const modules = await updateModules(hugo, { tmpPath });
    const { version, stack, updatedStack } = modules;
    Object.assign(known, { version, stack });
    checkVersion(site, version);
    const { packages, branchFiles, branchNodeModules } = await updatePackages(site, { tmpPath });

    if (modules.updatedModules.length === 0 && !packages.changed) {
      const result = { site, status: "Unchanged", version, updatedModules: [], packages };
      await recordTrace({ ...result, toolchain, stack }, { date, dryRun }); // every run leaves a trace, even without update
      return result;
    }

    // Build the branch as it was, then updated
    const branch = { files: { ...modules.branchFiles, ...branchFiles }, nodeModules: branchNodeModules };
    const { publicPath, beforePath } = await buildSite(hugo, { tmpPath, toolchain, hugoMismatch, branch });

    // Links to the changes of each module, breaking changes announced by their release notes
    const octokit = process.env.GH_TOKEN ? getOctokit() : null;
    const updatedModules = await collectModuleChanges(modules.updatedModules, { octokit });

    // 2–3. Screenshots before and after the update, both from local builds: only the modules
    // and packages differ. The live site stands in for "before" when the branch did not build.
    if (beforePath) await screenshotLocalBuild(site, date, beforePath, "before");
    else {
      await createScreenshots(site, { type: "before", date, baseUrl: site.website.url });
      await probePages(site, { type: "before", date, baseUrl: site.website.url });
    }
    await screenshotLocalBuild(site, date, publicPath, "after");

    // 4. Compare the screenshots, then what they cannot see: menus, JavaScript errors, forms.
    // A regression of either leaves the pull request open
    const before = beforePath ? "build" : "live";
    const screenshots = await compareScreenshots(site, { date });
    const interactions = await compareInteractions(site, { date, before });
    const comparison = {
      ...screenshots,
      status: screenshots.status === "Fail" || interactions.status === "Fail" ? "Fail" : "OK",
      before,
      interactions,
    };
    const reportParams = { site, date, comparison, updatedModules, packages, version };

    // 5–6. Branch, pull request, merge when there is no visual difference
    let pr = null;
    let merged = false;
    if (dryRun) {
      logger.info("Dry run: no branch, pull request or merge.");
    } else {
      const subject = updateSubject(updatedModules, packages);
      const branchName = await createBranch(site, { tmpPath, date, subject });
      const body = generateFullReport({ ...reportParams, includeScreenshots: false });
      pr = await createPullRequest(site, { date, branchName, body, subject });
      if (comparison.status === "OK") {
        ({ merged } = await mergePullRequest(site, { prNumber: pr.number, branchName }));
      }
    }

    // 8. Report for the maintenance website
    const report = generateFullReport({ ...reportParams, prUrl: pr?.url ?? null, merged });
    const params = {
      ...(merged ? updatedStack : stack), // versions now on the branch
      hugo: toolchain.hugo,
      go: toolchain.go,
      modules: updatedModules.length,
      packages: packages.manager ? packages.updated.length : null, // direct dependencies
      breaking: updatedModules.filter((module) => module.breaking).length || null, // modules announcing one
      pullRequest: pr?.url,
    };
    await createContent(site, { date, status: comparison.status, version, report, params });

    const result = {
      site,
      status: comparison.status,
      version,
      updatedModules,
      packages,
      diffPages: comparison.diffPages,
      interactionProblems: interactions.problems,
      interactionAlerts: interactions.alerts,
      unavailablePages: comparison.unavailablePages,
      prUrl: pr?.url ?? null,
      merged,
    };

    // 9–10. Push the report, notify. The site itself was handled: a report that could not
    // be pushed is flagged, it does not turn the update into an error
    if (!dryRun) {
      try {
        await commitMaintenance(site, date);
      } catch (err) {
        result.reportError = err.message;
        logger.error(`Report of ${site.name} not pushed: ${summarizeStderr(err.message) || err.message}`);
      }
      await notify(result);
    }

    return result;
  } catch (err) {
    if (err instanceof Error) err.report ??= known;
    throw err;
  } finally {
    // 7. Clean, whatever happened
    await cleanupTempDir(tmpPath);
  }
}
