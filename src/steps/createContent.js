// steps/createContent.js
import { readFile } from "node:fs/promises";
import path from "node:path";
import { frontMatter, pathExists, writeFile } from "../utils/file.js";
import { logger } from "../utils/logger.js";
import { formatDate } from "../utils/report/markdownGenerator.js";
import { contentDir } from "../utils/paths.js";

/** Statuses of a run that updated modules or packages (with screenshots and pull request) */
const UPDATE_STATUSES = new Set(["OK", "Fail"]);

/**
 * Path of the report: <date>.md, unless a trace (Unchanged / Error) would
 * overwrite the report of an update made the same day: it then gets a time suffix
 * @param {string} dir
 * @param {string} date
 * @param {string} status
 * @returns {Promise<string>}
 */
async function reportPath(dir, date, status) {
  const primary = path.join(dir, `${date}.md`);
  if (UPDATE_STATUSES.has(status)) return primary;

  const existing = await readFile(primary, "utf8").catch(() => "");
  if (!/^status: (OK|Fail)$/m.test(existing)) return primary;

  const time = new Date().toISOString().slice(11, 19).replaceAll(":", "");
  return path.join(dir, `${date}-${time}.md`);
}

/**
 * Writes the maintenance report of a site for the maintenance website:
 * content/websites/<site>/_index.md (only if missing) and content/websites/<site>/<date>.md
 * @param {Object} site - Normalized site config
 * @param {Object} options
 * @param {string} options.date - YYYY-MM-DD
 * @param {"OK"|"Fail"|"Unchanged"|"Error"} options.status
 * @param {string|null} [options.version] - Hugolify major version
 * @param {string} options.report - Markdown body
 * @param {Object} [options.params] - Extra front matter read by the maintenance website
 *   (hugo, go, modules, packages, pullRequest); empty values are left out
 * @returns {Promise<string>} Path of the report
 */
export async function createContent(site, { date, status, version = null, report, params = {} }) {
  const dir = contentDir(site.name);

  const indexPath = path.join(dir, "_index.md");
  if (!(await pathExists(indexPath))) {
    await writeFile(indexPath, frontMatter({ title: site.title }));
    logger.success(`Created ${indexPath}`);
  }

  const meta = {
    title: `Update (${formatDate(date, "en-US")})`,
    date: new Date().toISOString(),
    status,
    ...(version && { version }),
    ...Object.fromEntries(Object.entries(params).filter(([, value]) => value != null && value !== "")),
  };

  const filePath = await reportPath(dir, date, status);
  await writeFile(filePath, `${frontMatter(meta)}\n${report}`);
  logger.success(`Report created: ${filePath}`);
  return filePath;
}
