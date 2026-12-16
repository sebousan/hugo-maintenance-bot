// utils/packages/nodeModules.js — node_modules of the branch, kept aside for the build before the update
import { rename, rm } from "node:fs/promises";
import path from "node:path";
import { pathExists } from "../file.js";

export const NODE_MODULES = "node_modules";

/** Where the node_modules of the branch is kept, inside the clone (untracked: never committed) */
const BRANCH_NODE_MODULES = ".maintenance-node_modules-before";

/**
 * Moves the node_modules of the clone aside, before the packages are updated.
 * A rename: instant, and the relative links inside (workspaces, .bin, pnpm) still resolve.
 * @param {string} cwd - Clone of the site
 * @returns {Promise<string|null>} Folder it was moved to, null when there was none
 */
export async function setNodeModulesAside(cwd) {
  const current = path.join(cwd, NODE_MODULES);
  if (!(await pathExists(current))) return null;
  const aside = path.join(cwd, BRANCH_NODE_MODULES);
  await rename(current, aside);
  return aside;
}

/**
 * Puts the node_modules set aside back in place of the current one (the update failed)
 * @param {string} cwd
 * @param {string|null} aside - See setNodeModulesAside
 * @returns {Promise<void>}
 */
export async function restoreNodeModules(cwd, aside) {
  const current = path.join(cwd, NODE_MODULES);
  await rm(current, { recursive: true, force: true });
  if (aside) await rename(aside, current);
}

/**
 * Runs a task with the node_modules set aside in place of the current one,
 * then puts both back where they were
 * @template T
 * @param {string} cwd
 * @param {string} aside - See setNodeModulesAside
 * @param {() => Promise<T>} task
 * @returns {Promise<T>}
 */
export async function withNodeModules(cwd, aside, task) {
  const current = path.join(cwd, NODE_MODULES);
  const parked = (await pathExists(current)) ? `${aside}-swap` : null;
  if (parked) await rename(current, parked);
  try {
    await rename(aside, current);
    try {
      return await task();
    } finally {
      await rename(current, aside);
    }
  } finally {
    if (parked) await rename(parked, current);
  }
}
