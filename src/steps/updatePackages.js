// steps/updatePackages.js — update of the site's Node packages
import path from "node:path";
import { pathExists, readFiles, writeFiles } from "../utils/file.js";
import { logger, redact } from "../utils/logger.js";
import { installDependencies, upgradeDependencies } from "../utils/packages/install.js";
import { detectPackageManager, PACKAGE_FILES } from "../utils/packages/manager.js";
import { NODE_MODULES, restoreNodeModules, setNodeModulesAside } from "../utils/packages/nodeModules.js";
import { diffVersions, directDependencies, readInstalledVersions } from "../utils/packages/versions.js";

/**
 * Reason of a failed package manager command, on one line for the report
 * @param {Error} err
 * @returns {string}
 */
const reason = (err) => redact(err.message.split("\n")[0]);

/**
 * Installs the locked versions of the site's Node packages, then updates them within the
 * ranges of its package.json (yarn upgrade, npm update, pnpm update), like `yarn upgrade`
 * after `hugo mod get -u` by hand. The locked install is kept aside: the build before the
 * update uses it, so that the comparison shows what the packages changed too.
 * A failure is reported, never thrown: the modules are updated anyway.
 * @param {Object} site - Normalized site config
 * @param {{ tmpPath: string }} options
 * @returns {Promise<{ packages: { manager: string|null, updated: Array<{ name: string, before: string|null,
 *   after: string|null }>, changed: boolean, error: string|null }, branchFiles: Record<string, string|null>,
 *   branchNodeModules: string|null }>}
 *   `packages.manager`: null when the site has no package.json;
 *   `packages.updated`: the direct dependencies whose version changed;
 *   `packages.changed`: the package.json or the lock file of the branch changed (indirect dependencies too);
 *   `packages.error`: why the packages were not updated;
 *   `branchFiles`, `branchNodeModules`: package files and node_modules of the branch, to build it as it
 *   was (empty and null when the packages did not change)
 */
export async function updatePackages(site, { tmpPath }) {
  const unchanged = { branchFiles: {}, branchNodeModules: null };
  if (!(await pathExists(path.join(tmpPath, "package.json")))) {
    return { packages: { manager: null, updated: [], changed: false, error: null }, ...unchanged };
  }

  const manager = await detectPackageManager(site, tmpPath);
  const packages = { manager, updated: [], changed: false, error: null };
  const branchFiles = await readFiles(tmpPath, PACKAGE_FILES);
  const names = directDependencies(branchFiles["package.json"]);
  const nodeModules = path.join(tmpPath, NODE_MODULES);

  try {
    await installDependencies(manager, tmpPath);
  } catch (err) {
    // The site is still built, with what could be installed
    logger.warn(`Dependencies not installed (${err.message}): packages not updated, trying to build anyway…`);
    return { packages: { ...packages, error: `dependencies not installed: ${reason(err)}` }, ...unchanged };
  }
  const before = await readInstalledVersions(nodeModules, names);
  const branchNodeModules = await setNodeModulesAside(tmpPath);

  try {
    await upgradeDependencies(manager, tmpPath);
  } catch (err) {
    // Back to the branch: the modules are updated alone
    logger.warn(`Packages not updated (${err.message})`);
    await writeFiles(tmpPath, branchFiles);
    await restoreNodeModules(tmpPath, branchNodeModules);
    return { packages: { ...packages, error: reason(err) }, ...unchanged };
  }

  // Only the files of the branch count: a lock file created by the install is not committed (see createBranch)
  const updatedFiles = await readFiles(tmpPath, PACKAGE_FILES);
  packages.changed = Object.entries(branchFiles).some(
    ([name, content]) => content !== null && updatedFiles[name] !== content
  );
  if (!packages.changed) {
    logger.info("No package version changed.");
    return { packages, ...unchanged };
  }

  packages.updated = diffVersions(before, await readInstalledVersions(nodeModules, names));
  if (packages.updated.length === 0) logger.info("Only indirect dependencies changed.");
  for (const { name, before: from, after: to } of packages.updated) logger.info(`${name}: ${from ?? "∅"} → ${to ?? "∅"}`);

  return { packages, branchFiles, branchNodeModules };
}
