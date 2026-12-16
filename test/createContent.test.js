import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { createContent } from "../src/steps/createContent.js";
import { generateTraceReport } from "../src/utils/report/markdownGenerator.js";

const site = { name: "demo", title: "Demo: site", locale: "fr-FR" };
const date = "2026-12-13";

describe("createContent", () => {
  const cwd = process.cwd();
  let dir;

  before(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "hmb-test-"));
    process.chdir(dir);
  });
  after(async () => {
    process.chdir(cwd);
    await rm(dir, { recursive: true, force: true });
  });

  it("writes the section index with an escaped title, and a trace when nothing changed", async () => {
    const report = generateTraceReport({ site, date, status: "Unchanged", version: "v2" });
    const file = await createContent(site, { date, status: "Unchanged", version: "v2", report });

    assert.equal(file, path.join("content", "websites", "demo", `${date}.md`));
    assert.match(await readFile("content/websites/demo/_index.md", "utf8"), /title: "Demo: site"/);
    const trace = await readFile(file, "utf8");
    assert.match(trace, /^status: Unchanged$/m);
    assert.match(trace, /^version: v2$/m);
    assert.match(trace, /No module or package update/);
  });

  it("lets an update report replace a trace of the same day, with its extra front matter", async () => {
    const params = { hugo: "0.146.4", go: null, modules: 3, pullRequest: "https://github.com/o/r/pull/7" };
    await createContent(site, { date, status: "OK", report: "full report", params });
    const report = await readFile(`content/websites/demo/${date}.md`, "utf8");
    assert.match(report, /^status: OK$/m);
    assert.match(report, /^hugo: 0\.146\.4$/m);
    assert.match(report, /^modules: 3$/m);
    assert.match(report, /^pullRequest: https:\/\/github\.com\/o\/r\/pull\/7$/m);
    assert.doesNotMatch(report, /^go:/m);
  });

  it("never overwrites an update report with a later trace", async () => {
    const report = generateTraceReport({ site, date, status: "Error", error: "boom" });
    const file = await createContent(site, { date, status: "Error", report });

    assert.notEqual(file, path.join("content", "websites", "demo", `${date}.md`));
    assert.match(await readFile(`content/websites/demo/${date}.md`, "utf8"), /^status: OK$/m);
    assert.match(await readFile(file, "utf8"), /boom/);
    assert.equal((await readdir("content/websites/demo")).length, 3);
  });
});
