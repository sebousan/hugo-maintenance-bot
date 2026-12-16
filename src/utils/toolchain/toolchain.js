// utils/toolchain/toolchain.js
import { readFile } from "node:fs/promises";
import path from "node:path";
import { run } from "../exec.js";

const VERSION_KEYS = { hugo: "HUGO_VERSION", go: "GO_VERSION", sass: "DART_SASS_VERSION" };

/**
 * Hugo, Go and Dart Sass versions pinned in a netlify.toml ([build.environment], else the first one found).
 * Only reads `KEY = "value"` lines: no TOML dependency for three strings.
 * @param {string} toml
 * @returns {{ hugo: string|null, go: string|null, sass: string|null }}
 */
export function parseNetlifyVersions(toml) {
  const found = { build: {}, other: {} };
  let section = "";

  for (const line of toml.split(/\r?\n/)) {
    const header = line.match(/^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(#.*)?$/);
    if (header) {
      section = header[1];
      continue;
    }
    const entry = line.match(/^\s*([A-Z_]+)\s*=\s*["']v?([0-9][\w.+-]*)["']/);
    if (!entry) continue;
    const scope = section === "build.environment" ? found.build : found.other;
    scope[entry[1]] ??= entry[2];
  }

  return Object.fromEntries(
    Object.entries(VERSION_KEYS).map(([name, key]) => [name, found.build[key] ?? found.other[key] ?? null]),
  );
}

/**
 * Hugo, Go and Dart Sass versions the site is deployed with (its netlify.toml), when pinned
 * @param {string} dir - Site folder
 * @returns {Promise<{ hugo: string|null, go: string|null, sass: string|null }>}
 */
export async function readToolchain(dir) {
  const toml = await readFile(path.join(dir, "netlify.toml"), "utf8").catch(() => "");
  return parseNetlifyVersions(toml);
}

let localHugo;

/**
 * Version of the Hugo binary used by the bot (e.g. "0.165.0"), null if unknown
 * @returns {Promise<string|null>}
 */
export function localHugoVersion() {
  localHugo ??= run("hugo", ["version"])
    .then((output) => output.match(/v(\d+\.\d+\.\d+)/)?.[1] ?? null)
    .catch(() => null);
  return localHugo;
}

/**
 * Whether two versions differ on major.minor ("0.146.4" vs "0.165.0")
 * @param {string|null} a
 * @param {string|null} b
 * @returns {boolean}
 */
export function differentMinor(a, b) {
  if (!a || !b) return false;
  const minor = (version) => version.split(".").slice(0, 2).join(".");
  return minor(a) !== minor(b);
}
