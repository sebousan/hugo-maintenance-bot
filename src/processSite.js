// processSite.js
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { cleanupTempDir } from "./steps/cleanupTempDir.js";
import { commitMaintenance } from "./steps/commitMaintenance.js";
import { compareScreenshots } from "./steps/compareScreenshots.js";
import { createBranch } from "./steps/createBranch.js";
import { createContent } from "./steps/createContent.js";
import { createPullRequest } from "./steps/createPullRequest.js";
import { createScreenshots } from "./steps/createScreenshots.js";
import { mergePullRequest } from "./steps/mergePullRequest.js";
import { recordTrace } from "./steps/recordTrace.js";
import { updateModules } from "./steps/updateModules.js";
import { summarizeStderr } from "./utils/exec.js";
import { logger } from "./utils/logger.js";
import { generateFullReport } from "./utils/markdownGenerator.js";
import { notify } from "./utils/notifiers/index.js";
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
 * Screenshots the local build, served on a temporary local server
 * @param {Object} site
 * @param {string} date
 * @param {string} publicPath
 */
async function screenshotLocalBuild(site, date, publicPath) {
  const server = await startStaticServer(publicPath);
  try {
    await createScreenshots(site, { type: "after", date, baseUrl: server.url });
  } finally {
    await server.close();
  }
}

/**
 * Runs the whole maintenance of one site
 * @param {Object} site - Normalized site config
 * @param {{ date: string, dryRun?: boolean, systemHugo?: boolean }} options
 * @returns {Promise<Object>} Result: { site, status, version, updatedModules, diffPages, prUrl, merged }
 */
export async function processSite(site, { date, dryRun = false, systemHugo = false }) {
  const tmpPath = await mkdtemp(path.join(os.tmpdir(), `${site.name}-${Date.now()}-`));

  try {
    // 1. Clone, update the modules, build
    const { hasChanges, publicPath, updatedModules, version, toolchain, stack, updatedStack } = await updateModules(
      site,
      { tmpPath, systemHugo },
    );
    checkVersion(site, version);
    if (!hasChanges) {
      const result = { site, status: "Unchanged", version, updatedModules };
      await recordTrace({ ...result, toolchain, stack }, { date, dryRun }); // every run leaves a trace, even without update
      return result;
    }

    // 2–3. Screenshots: online site (before) and local build (after)
    await createScreenshots(site, { type: "before", date, baseUrl: site.website.url });
    await screenshotLocalBuild(site, date, publicPath);

    // 4. Compare
    const comparison = await compareScreenshots(site, { date });
    const reportParams = { site, date, comparison, updatedModules, version };

    // 5–6. Branch, pull request, merge when there is no visual difference
    let pr = null;
    let merged = false;
    if (dryRun) {
      logger.info("Dry run: no branch, pull request or merge.");
    } else {
      const branchName = await createBranch(site, { tmpPath, date });
      const body = generateFullReport({ ...reportParams, includeScreenshots: false });
      pr = await createPullRequest(site, { date, branchName, body });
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
      pullRequest: pr?.url,
    };
    await createContent(site, { date, status: comparison.status, version, report, params });

    const result = {
      site,
      status: comparison.status,
      version,
      updatedModules,
      diffPages: comparison.diffPages,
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
  } finally {
    // 7. Clean, whatever happened
    await cleanupTempDir(tmpPath);
  }
}
