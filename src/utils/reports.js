// utils/reports.js
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import YAML from "yaml";
import { CONTENT_DIR } from "../config.js";

const FRONT_MATTER = /^---\n([\s\S]*?\n)?---\n/;
const PULL_REQUEST = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)\/?$/;

/**
 * Splits a GitHub pull request URL
 * @param {unknown} url
 * @returns {{ owner: string, repo: string, number: number } | null}
 */
export function parsePullRequestUrl(url) {
  const match = typeof url === "string" ? PULL_REQUEST.exec(url.trim()) : null;
  return match ? { owner: match[1], repo: match[2], number: Number(match[3]) } : null;
}

/**
 * Reads the front matter of a report
 * @param {string} text - Markdown file
 * @returns {Record<string, unknown> | null} Null without a front matter
 */
export function readFrontMatter(text) {
  const match = FRONT_MATTER.exec(text);
  return match ? (YAML.parse(match[1] ?? "") ?? {}) : null;
}

/**
 * Sets front matter values of a report, keeping its other values, their
 * order and the body untouched
 * @param {string} text - Markdown file
 * @param {Record<string, unknown>} values
 * @returns {string}
 */
export function setFrontMatter(text, values) {
  const match = FRONT_MATTER.exec(text);
  if (!match) throw new Error("No front matter");
  const doc = YAML.parseDocument(match[1] ?? "");
  for (const [key, value] of Object.entries(values)) doc.set(key, value);
  return `---\n${doc.toString()}---\n${text.slice(match[0].length)}`;
}

/**
 * Reports of the maintenance website: content/websites/<site>/<date>.md
 * @param {string} [root]
 * @returns {Promise<Array<{ file: string, siteName: string, data: Record<string, unknown> }>>}
 */
export async function listReports(root = CONTENT_DIR) {
  const dirs = await readdir(root, { withFileTypes: true }).catch((err) => {
    if (err.code === "ENOENT") return [];
    throw err;
  });

  const reports = [];
  for (const dir of dirs.filter((entry) => entry.isDirectory())) {
    const files = await readdir(path.join(root, dir.name));
    for (const name of files.filter((file) => file.endsWith(".md") && !file.startsWith("_index")).sort()) {
      const file = path.join(root, dir.name, name);
      const data = readFrontMatter(await readFile(file, "utf8"));
      if (data) reports.push({ file, siteName: dir.name, data });
    }
  }
  return reports;
}

/**
 * Writes front matter values to a report file
 * @param {string} file
 * @param {Record<string, unknown>} values
 * @returns {Promise<void>}
 */
export async function updateReport(file, values) {
  await writeFile(file, setFrontMatter(await readFile(file, "utf8"), values));
}
