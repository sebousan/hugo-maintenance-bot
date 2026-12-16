import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { readFiles, writeFiles } from "../src/utils/file.js";
import { buildNotificationPayload } from "../src/utils/notifiers/message.js";
import { detectPackageManager } from "../src/utils/packages/manager.js";
import { restoreNodeModules, setNodeModulesAside, withNodeModules } from "../src/utils/packages/nodeModules.js";
import { diffVersions, directDependencies, readInstalledVersions } from "../src/utils/packages/versions.js";
import { generateFullReport, generatePackagesSection, generateTraceReport } from "../src/utils/report/markdownGenerator.js";
import { updateSubject } from "../src/utils/report/subject.js";

/** Writes node_modules/<name>/package.json with a version */
async function install(nodeModules, name, version) {
  await mkdir(path.join(nodeModules, name), { recursive: true });
  await writeFile(path.join(nodeModules, name, "package.json"), JSON.stringify({ name, version }));
}

const versionOf = (dir, name) => readFile(path.join(dir, name, "package.json"), "utf8").then((json) => JSON.parse(json).version);

describe("direct dependencies", () => {
  it("lists every kind of dependency once, sorted, and ignores names that are not npm names", () => {
    const manifest = JSON.stringify({
      dependencies: { postcss: "^8" },
      devDependencies: { "@hugolify/prettier-config": "^0.3.1", postcss: "^8", "../../etc": "1" },
      optionalDependencies: { fsevents: "^2" },
      peerDependencies: { ignored: "^1" },
    });
    assert.deepEqual(directDependencies(manifest), ["@hugolify/prettier-config", "fsevents", "postcss"]);
  });

  it("returns nothing for a missing or broken package.json", () => {
    assert.deepEqual(directDependencies(null), []);
    assert.deepEqual(directDependencies("{ not json"), []);
  });
});

describe("installed versions", () => {
  let dir;
  before(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "hmb-packages-"));
    await install(dir, "postcss", "8.4.0");
    await install(dir, "@hugolify/prettier-config", "0.3.1");
    await install(dir, "weird", "1.0.0 | injected");
  });
  after(() => rm(dir, { recursive: true, force: true }));

  it("reads node_modules, null when missing or not a plain version", async () => {
    const versions = await readInstalledVersions(dir, ["@hugolify/prettier-config", "missing", "postcss", "weird"]);
    assert.deepEqual(Object.fromEntries(versions), {
      "@hugolify/prettier-config": "0.3.1",
      missing: null,
      postcss: "8.4.0",
      weird: null,
    });
  });

  it("diffs the versions: changed, added, removed", () => {
    const before = new Map([["a", "1.0.0"], ["b", "2.0.0"], ["c", "3.0.0"], ["gone", null]]);
    const after = new Map([["a", "1.0.0"], ["b", "2.1.0"], ["c", null], ["d", "4.0.0"]]);
    assert.deepEqual(diffVersions(before, after), [
      { name: "b", before: "2.0.0", after: "2.1.0" },
      { name: "c", before: "3.0.0", after: null },
      { name: "d", before: null, after: "4.0.0" },
    ]);
  });
});

describe("package manager and files", () => {
  let dir;
  before(async () => (dir = await mkdtemp(path.join(os.tmpdir(), "hmb-pm-"))));
  after(() => rm(dir, { recursive: true, force: true }));

  it("follows the site config, then the lock file, then defaults to yarn", async () => {
    assert.equal(await detectPackageManager({}, dir), "yarn");
    await writeFile(path.join(dir, "package-lock.json"), "{}");
    assert.equal(await detectPackageManager({}, dir), "npm");
    await writeFile(path.join(dir, "pnpm-lock.yaml"), "");
    assert.equal(await detectPackageManager({}, dir), "pnpm");
    assert.equal(await detectPackageManager({ packageManager: "yarn" }, dir), "yarn");
  });

  it("reads files (null when missing) and writes them back, removing the missing ones", async () => {
    await writeFile(path.join(dir, "yarn.lock"), "created by the install");
    const files = await readFiles(dir, ["package-lock.json", "absent.lock"]);
    assert.deepEqual(files, { "package-lock.json": "{}", "absent.lock": null });

    await writeFile(path.join(dir, "package-lock.json"), "updated");
    await writeFiles(dir, { ...files, "yarn.lock": null });
    assert.deepEqual(await readFiles(dir, ["package-lock.json", "yarn.lock"]), { "package-lock.json": "{}", "yarn.lock": null });
  });
});

describe("node_modules of the branch", () => {
  let dir;
  before(async () => (dir = await mkdtemp(path.join(os.tmpdir(), "hmb-nm-"))));
  after(() => rm(dir, { recursive: true, force: true }));

  it("is set aside, swapped in for a task, then everything is back in place", async () => {
    const nodeModules = path.join(dir, "node_modules");
    await install(nodeModules, "postcss", "8.4.0");
    const aside = await setNodeModulesAside(dir);
    await install(nodeModules, "postcss", "8.5.0"); // the update

    const during = await withNodeModules(dir, aside, () => versionOf(nodeModules, "postcss"));
    assert.equal(during, "8.4.0");
    assert.equal(await versionOf(nodeModules, "postcss"), "8.5.0");
    assert.equal(await versionOf(aside, "postcss"), "8.4.0");
  });

  it("puts both back when the task fails", async () => {
    const nodeModules = path.join(dir, "node_modules");
    const aside = path.join(dir, ".maintenance-node_modules-before");
    await assert.rejects(withNodeModules(dir, aside, async () => { throw new Error("build failed"); }), /build failed/);
    assert.equal(await versionOf(nodeModules, "postcss"), "8.5.0");
    assert.equal(await versionOf(aside, "postcss"), "8.4.0");
  });

  it("is restored when the update fails", async () => {
    const aside = path.join(dir, ".maintenance-node_modules-before");
    await restoreNodeModules(dir, aside);
    assert.equal(await versionOf(path.join(dir, "node_modules"), "postcss"), "8.4.0");
  });

  it("is not set aside when there is none", async () => {
    const empty = await mkdtemp(path.join(os.tmpdir(), "hmb-nm-empty-"));
    assert.equal(await setNodeModulesAside(empty), null);
    await rm(empty, { recursive: true, force: true });
  });
});

describe("packages in the report", () => {
  const updated = [
    { name: "@uncinq/css-components", before: "1.22.1", after: "1.23.0" },
    { name: "postcss", before: "8.4.0", after: "8.5.0" },
  ];
  const packages = { manager: "yarn", updated, changed: true, error: null };

  it("lists the updated packages with their version before and after, linked to npm", () => {
    const section = generatePackagesSection(packages);
    assert.match(section, /^## Updated packages$/m);
    assert.match(section, /\| \[`@uncinq\/css-components`\]\(https:\/\/www\.npmjs\.com\/package\/@uncinq\/css-components\) \| 1\.22\.1 \| 1\.23\.0 \|/);
    assert.match(section, /\| \[`postcss`\]\(https:\/\/www\.npmjs\.com\/package\/postcss\) \| 8\.4\.0 \| 8\.5\.0 \|/);
  });

  it("tells an update of the lock file only, a failure, or nothing", () => {
    assert.match(generatePackagesSection({ ...packages, updated: [] }), /Indirect dependencies only \(`yarn\.lock`\)/);
    assert.match(generatePackagesSection({ ...packages, updated: [], changed: false }), /No packages updated\./);
    const failed = generatePackagesSection({ ...packages, updated: [], changed: false, error: '"yarn upgrade" failed' });
    assert.match(failed, /⚠️ Not updated: "yarn upgrade" failed/);
  });

  it("has no section without package.json", () => {
    assert.equal(generatePackagesSection({ manager: null, updated: [], changed: false, error: null }), "");
    assert.equal(generatePackagesSection(), "");
  });

  it("comes right after the modules in the full report", () => {
    const site = { name: "demo", locale: "en-US", website: { pages: ["/"] }, screenshots: ["mobile"] };
    const comparison = { status: "OK", diffPages: [], details: {} };
    const report = generateFullReport({ site, date: "2026-12-16", comparison, packages, includeScreenshots: false });
    assert.ok(report.indexOf("## Updated modules") < report.indexOf("## Updated packages"));
  });

  it("is in the trace of a run without update", () => {
    const site = { name: "demo", locale: "en-US" };
    const unchanged = generateTraceReport({ site, date: "2026-12-16", status: "Unchanged", packages: { ...packages, changed: false } });
    assert.match(unchanged, /No module or package update: the site is up to date/);
    const failed = generateTraceReport({ site, date: "2026-12-16", status: "Unchanged", packages: { error: "registry down" } });
    assert.match(failed, /⚠️ Packages not updated: registry down/);
    assert.doesNotMatch(failed, /up to date/);
  });

  it("is in the notification", () => {
    const site = { title: "Demo" };
    const fields = (params) => Object.fromEntries(buildNotificationPayload({ site, status: "OK", ...params }).fields.map((f) => [f.name, f.value]));
    assert.equal(fields({ packages })["Updated packages"], "@uncinq/css-components: 1.22.1 → 1.23.0\npostcss: 8.4.0 → 8.5.0");
    assert.equal(fields({ packages: { ...packages, updated: [] } })["Updated packages"], "Indirect dependencies only");
    assert.equal(fields({ packages: { ...packages, updated: [], changed: false, error: "registry down" } })["⚠️ Packages not updated"], "registry down");
  });

  it("names what was updated, for the commit and the pull request", () => {
    const modules = [{ path: "github.com/hugolify/hugolify-theme/v2" }];
    assert.equal(updateSubject(modules, { changed: false }), "Hugo modules");
    assert.equal(updateSubject([], { changed: true }), "packages");
    assert.equal(updateSubject(modules, { changed: true }), "Hugo modules and packages");
  });
});
