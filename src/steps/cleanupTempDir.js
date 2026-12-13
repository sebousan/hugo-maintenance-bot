// steps/cleanupTempDir.js
import { rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { logger } from "../utils/logger.js";

/**
 * Deletes a temporary folder. Never throws: cleaning must not hide the real outcome.
 * @param {string|null} tmpPath
 * @returns {Promise<boolean>} True if the folder is gone
 */
export async function cleanupTempDir(tmpPath) {
  if (!tmpPath) return false;

  // Safety net: only ever delete inside the OS temp folder
  const target = path.resolve(tmpPath);
  if (!target.startsWith(`${path.resolve(os.tmpdir())}${path.sep}`)) {
    logger.error(`Refusing to delete ${tmpPath}: outside of ${os.tmpdir()}`);
    return false;
  }

  try {
    await rm(target, { recursive: true, force: true });
    logger.info(`Temp folder removed: ${target}`);
    return true;
  } catch (err) {
    logger.warn(`Failed to remove temp folder ${target}: ${err.message}`);
    return false;
  }
}
