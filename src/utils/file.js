// utils/file.js
import { access, mkdir, readFile, rm, writeFile as fsWriteFile } from "node:fs/promises";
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
 * Reads several files of a folder
 * @param {string} cwd
 * @param {string[]} names - Paths relative to cwd
 * @returns {Promise<Record<string, string|null>>} File → content, null when missing
 */
export async function readFiles(cwd, names) {
  const entries = await Promise.all(
    names.map(async (name) => [name, await readFile(path.join(cwd, name), "utf8").catch(() => null)])
  );
  return Object.fromEntries(entries);
}

/**
 * Writes several files of a folder back (see readFiles): a null content removes the file
 * @param {string} cwd
 * @param {Record<string, string|null>} files
 * @returns {Promise<void>}
 */
export async function writeFiles(cwd, files) {
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(cwd, name);
    if (content === null) await rm(file, { force: true });
    else await fsWriteFile(file, content);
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
