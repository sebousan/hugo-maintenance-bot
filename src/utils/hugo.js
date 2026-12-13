// utils/hugo.js
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { chmod, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { CACHE_DIR } from "../config.js";
import { run } from "./exec.js";
import { pathExists } from "./file.js";
import { logger } from "./logger.js";
import { localHugoVersion } from "./toolchain.js";

const RELEASES_URL = "https://github.com/gohugoio/hugo/releases/download";
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
const DOWNLOAD_TIMEOUT = 5 * 60_000;

/**
 * Release archives of a Hugo version for a platform, best first (extended edition first)
 * @param {string} version - e.g. "0.146.4"
 * @param {string} [platform]
 * @param {string} [arch]
 * @returns {string[]} Asset names; empty when Hugo publishes nothing usable for the platform
 */
export function assetCandidates(version, platform = process.platform, arch = process.arch) {
  const editions = ["hugo_extended", "hugo"];
  if (platform === "linux") {
    const cpu = { x64: "amd64", arm64: "arm64" }[arch];
    return cpu ? editions.map((edition) => `${edition}_${version}_linux-${cpu}.tar.gz`) : [];
  }
  if (platform === "darwin") {
    // Archives up to Hugo 0.148, installer packages since
    return ["tar.gz", "pkg"].flatMap((ext) => editions.map((edition) => `${edition}_${version}_darwin-universal.${ext}`));
  }
  return [];
}

/**
 * Parses the checksums file of a Hugo release
 * @param {string} text
 * @returns {Map<string, string>} Asset name → SHA-256 (hex)
 */
export function parseChecksums(text) {
  const checksums = new Map();
  for (const line of text.split(/\r?\n/)) {
    const match = line.trim().match(/^([a-f0-9]{64})\s+\*?(\S+)$/i);
    if (match) checksums.set(match[2], match[1].toLowerCase());
  }
  return checksums;
}

/**
 * GET a URL (GitHub release files are public: no token is sent)
 * @param {string} url
 * @returns {Promise<Response>}
 */
async function get(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT) });
  if (!response.ok) throw new Error(`GET ${url}: HTTP ${response.status}`);
  return response;
}

/**
 * Downloads a file, hashing it on the fly
 * @param {string} url
 * @param {string} filePath
 * @returns {Promise<string>} SHA-256 (hex)
 */
async function download(url, filePath) {
  const response = await get(url);
  const hash = createHash("sha256");
  const hasher = new Transform({
    transform(chunk, _encoding, callback) {
      hash.update(chunk);
      callback(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(response.body), hasher, createWriteStream(filePath));
  return hash.digest("hex");
}

/**
 * Takes the hugo binary out of a release archive
 * @param {string} archive - .tar.gz or .pkg (macOS)
 * @param {string} workDir - Empty folder
 * @returns {Promise<string>} Path of the extracted binary
 */
async function extract(archive, workDir) {
  if (archive.endsWith(".pkg")) {
    const expanded = path.join(workDir, "pkg"); // pkgutil creates it
    await run("pkgutil", ["--expand-full", archive, expanded]);
    return path.join(expanded, "Payload", "hugo");
  }
  const out = path.join(workDir, "out");
  await mkdir(out);
  await run("tar", ["-xzf", archive, "-C", out, "hugo"]); // the binary only
  return path.join(out, "hugo");
}

/**
 * Downloads a Hugo release once and keeps it in the cache; the archive must match
 * the SHA-256 published with the release, and the binary must report the expected version.
 * @param {string} version - e.g. "0.146.4"
 * @param {{ cacheDir?: string }} [options]
 * @returns {Promise<string>} Path of the hugo binary
 */
export async function installHugo(version, { cacheDir = path.join(CACHE_DIR, "hugo") } = {}) {
  if (!VERSION_PATTERN.test(version)) throw new Error(`Invalid Hugo version "${version}"`);

  const dir = path.join(cacheDir, version);
  const bin = path.join(dir, "hugo");
  if (await pathExists(bin)) return bin;

  const releaseUrl = `${RELEASES_URL}/v${version}`;
  const checksums = parseChecksums(await (await get(`${releaseUrl}/hugo_${version}_checksums.txt`)).text());
  const asset = assetCandidates(version).find((name) => checksums.has(name));
  if (!asset) throw new Error(`Hugo ${version} has no release for ${process.platform}-${process.arch}`);

  logger.info(`Downloading Hugo ${version} (${asset})…`);
  await mkdir(cacheDir, { recursive: true });
  const workDir = await mkdtemp(path.join(cacheDir, `.${version}-`));
  try {
    const archive = path.join(workDir, asset);
    const sha256 = await download(`${releaseUrl}/${asset}`, archive);
    if (sha256 !== checksums.get(asset)) throw new Error(`Checksum mismatch for ${asset}`);

    const extracted = await extract(archive, workDir);
    await chmod(extracted, 0o755);
    const reported = await run(extracted, ["version"]);
    if (!reported.includes(`v${version}`)) throw new Error(`${asset} is not Hugo ${version}: ${reported}`);

    await mkdir(dir, { recursive: true });
    await rename(extracted, bin);
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
  logger.success(`Hugo ${version} installed in ${dir}`);
  return bin;
}

const installs = new Map();

/**
 * Hugo to run for a site: the version it is deployed with (pinned in its netlify.toml),
 * so that the bot builds what production builds. Falls back on the `hugo` of the PATH
 * when nothing is pinned, when asked to, or when the pinned version cannot be installed.
 * @param {string|null} pinned - Pinned version, e.g. "0.146.4"
 * @param {{ systemHugo?: boolean }} [options]
 * @returns {Promise<{ bin: string, version: string|null, pinned: boolean }>}
 */
export async function resolveHugo(pinned, { systemHugo = false } = {}) {
  if (pinned && !systemHugo) {
    if (!installs.has(pinned)) installs.set(pinned, installHugo(pinned));
    try {
      return { bin: await installs.get(pinned), version: pinned, pinned: true };
    } catch (err) {
      installs.delete(pinned);
      logger.warn(`Hugo ${pinned} not installed (${err.message}): using the hugo of the PATH`);
    }
  }
  return { bin: "hugo", version: await localHugoVersion(), pinned: false };
}
