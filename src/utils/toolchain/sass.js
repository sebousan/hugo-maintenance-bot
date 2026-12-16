// utils/toolchain/sass.js
import { mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import path from "node:path";
import { CACHE_DIR } from "../../config.js";
import { download, get } from "./download.js";
import { run } from "../exec.js";
import { pathExists } from "../file.js";
import { logger } from "../logger.js";

const RELEASES_API = "https://api.github.com/repos/sass/dart-sass/releases/tags";
const RELEASES_URL = "https://github.com/sass/dart-sass/releases/download";
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

/**
 * Release archive of a Dart Sass version for a platform
 * @param {string} version - e.g. "1.109.0"
 * @param {string} [platform]
 * @param {string} [arch]
 * @returns {string|null} Asset name; null when Dart Sass publishes nothing usable for the platform
 */
export function sassAsset(version, platform = process.platform, arch = process.arch) {
  const system = { linux: "linux", darwin: "macos" }[platform];
  const cpu = { x64: "x64", arm64: "arm64" }[arch];
  return system && cpu ? `dart-sass-${version}-${system}-${cpu}.tar.gz` : null;
}

/**
 * SHA-256 of the assets of a Dart Sass release, as GitHub records them (the project
 * publishes no checksums file). The token, when there is one, only goes to the GitHub API.
 * @param {string} version
 * @returns {Promise<Map<string, string>>} Asset name → SHA-256 (hex)
 */
export async function fetchDigests(version) {
  const headers = { Accept: "application/vnd.github+json", "User-Agent": "hugo-maintenance-bot" };
  if (process.env.GH_TOKEN) headers.Authorization = `Bearer ${process.env.GH_TOKEN}`;
  const release = await (await get(`${RELEASES_API}/${version}`, { headers })).json();

  const digests = new Map();
  for (const { name, digest } of release.assets ?? []) {
    const sha256 = String(digest ?? "").match(/^sha256:([a-f0-9]{64})$/i)?.[1];
    if (sha256) digests.set(name, sha256.toLowerCase());
  }
  return digests;
}

/**
 * Downloads a Dart Sass release once and keeps it in the cache; the archive must match
 * the SHA-256 GitHub records for it, and `sass --version` must report the expected version.
 * @param {string} version - e.g. "1.109.0"
 * @param {{ cacheDir?: string }} [options]
 * @returns {Promise<string>} Folder holding the `sass` executable
 */
export async function installDartSass(version, { cacheDir = path.join(CACHE_DIR, "dart-sass") } = {}) {
  if (!VERSION_PATTERN.test(version)) throw new Error(`Invalid Dart Sass version "${version}"`);

  const dir = path.join(cacheDir, version);
  if (await pathExists(path.join(dir, "sass"))) return dir;

  const asset = sassAsset(version);
  if (!asset) throw new Error(`Dart Sass ${version} has no release for ${process.platform}-${process.arch}`);
  const sha256 = (await fetchDigests(version)).get(asset);
  if (!sha256) throw new Error(`No SHA-256 recorded for ${asset}`);

  logger.info(`Downloading Dart Sass ${version} (${asset})…`);
  await mkdir(cacheDir, { recursive: true });
  const workDir = await mkdtemp(path.join(cacheDir, `.${version}-`));
  try {
    const archive = path.join(workDir, asset);
    if ((await download(`${RELEASES_URL}/${version}/${asset}`, archive)) !== sha256) {
      throw new Error(`Checksum mismatch for ${asset}`);
    }

    // The sass script runs the Dart VM and snapshot of its src/ folder: the whole folder is kept
    const out = path.join(workDir, "out");
    await mkdir(out);
    await run("tar", ["-xzf", archive, "-C", out, "dart-sass"]);
    const extracted = path.join(out, "dart-sass");
    const reported = await run(path.join(extracted, "sass"), ["--version"]);
    if (reported !== version) throw new Error(`${asset} is not Dart Sass ${version}: ${reported}`);

    await rm(dir, { recursive: true, force: true }); // an incomplete earlier install
    await rename(extracted, dir);
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
  logger.success(`Dart Sass ${version} installed in ${dir}`);
  return dir;
}

const installs = new Map();

/**
 * Dart Sass for the builds of a site: the version it is deployed with (pinned in its
 * netlify.toml), since Hugo needs a `sass` executable in the PATH to compile Sass with it.
 * @param {string|null} pinned - Pinned version, e.g. "1.109.0"
 * @returns {Promise<string|null>} Folder to put first in the PATH; null when nothing is pinned or
 *   the pinned version cannot be installed (Hugo then uses the sass of the PATH, if any)
 */
export async function resolveDartSass(pinned) {
  if (!pinned) return null;
  if (!installs.has(pinned)) installs.set(pinned, installDartSass(pinned));
  try {
    return await installs.get(pinned);
  } catch (err) {
    installs.delete(pinned);
    logger.warn(`Dart Sass ${pinned} not installed (${err.message}): using the sass of the PATH, if any`);
    return null;
  }
}
