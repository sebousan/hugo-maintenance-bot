// utils/packages/versions.js — versions of a site's direct dependencies
import { readFile } from "node:fs/promises";
import path from "node:path";

const DEPENDENCY_FIELDS = ["dependencies", "devDependencies", "optionalDependencies"];

/** npm package names: anything else (a path…) is never looked up in node_modules */
const PACKAGE_NAME = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/i;

/** Versions written in the report: nothing that could inject Markdown */
const VERSION = /^[\w.+-]+$/;

/**
 * Names of the direct dependencies of a package.json
 * @param {string|null} packageJson - Content of the package.json
 * @returns {string[]} Sorted names
 */
export function directDependencies(packageJson) {
  let manifest;
  try {
    manifest = JSON.parse(packageJson ?? "{}");
  } catch {
    return [];
  }
  const names = DEPENDENCY_FIELDS.flatMap((field) => Object.keys(manifest?.[field] ?? {}));
  return [...new Set(names)].filter((name) => PACKAGE_NAME.test(name)).sort();
}

/**
 * Installed version of each dependency, read from node_modules/<name>/package.json
 * @param {string} nodeModules - node_modules folder
 * @param {string[]} names
 * @returns {Promise<Map<string, string|null>>} Name → version, null when not installed
 */
export async function readInstalledVersions(nodeModules, names) {
  const entries = await Promise.all(
    names.map(async (name) => {
      const manifest = await readFile(path.join(nodeModules, name, "package.json"), "utf8").catch(() => null);
      let version = null;
      try {
        version = JSON.parse(manifest)?.version ?? null;
      } catch {
        // not installed, or not a package
      }
      return [name, typeof version === "string" && VERSION.test(version) ? version : null];
    })
  );
  return new Map(entries);
}

/**
 * Lists the dependencies whose installed version changed
 * @param {Map<string, string|null>} before
 * @param {Map<string, string|null>} after
 * @returns {Array<{ name: string, before: string|null, after: string|null }>}
 */
export function diffVersions(before, after) {
  const names = [...new Set([...before.keys(), ...after.keys()])].sort();
  return names
    .filter((name) => (before.get(name) ?? null) !== (after.get(name) ?? null))
    .map((name) => ({ name, before: before.get(name) ?? null, after: after.get(name) ?? null }));
}
