// utils/file.js
import { access, mkdir, writeFile as fsWriteFile } from "node:fs/promises";
import path from "node:path";
import YAML from "yaml";

/**
 * Writes a file, creating its parent folders
 * @param {string} filePath
 * @param {string|Buffer} content
 * @returns {Promise<void>}
 */
export async function writeFile(filePath, content) {
  await mkdir(path.dirname(filePath), { recursive: true });
  await fsWriteFile(filePath, content);
}

/**
 * Checks whether a path exists
 * @param {string} filePath
 * @returns {Promise<boolean>}
 */
export async function pathExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Builds a front matter block; values are YAML-escaped (titles with ":" etc.)
 * @param {Record<string, unknown>} data
 * @returns {string}
 */
export function frontMatter(data) {
  return `---\n${YAML.stringify(data)}---\n`;
}
