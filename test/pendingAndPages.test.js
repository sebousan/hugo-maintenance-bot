import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PNG } from "pngjs";
import { after, before, describe, it } from "node:test";
import { compareScreenshots } from "../src/steps/compareScreenshots.js";
import { findOpenPullRequest } from "../src/steps/findOpenPullRequest.js";
import { buildNotificationPayload } from "../src/utils/notifiers/message.js";
import {
  generateBreakingSection,
  generateFullReport,
  generateModulesSection,
  generateTraceReport,
} from "../src/utils/report/markdownGenerator.js";
import { screenshotDir, screenshotFileName } from "../src/utils/paths.js";

const site = {
  name: "demo",
  title: "Demo",
  file: "datas/others/demo.yml",
  locale: "en-US",
  repository: { repo: "o/demo", branch: "main" },
  website: { url: "https://demo.example", pages: ["/", "/missing/", "/gone/"] },
  screenshots: ["mobile"],
};
const date = "2026-12-13";

async function writePng(file) {
  const png = new PNG({ width: 4, height: 4 });
  png.data.fill(255);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, PNG.sync.write(png));
}

describe("compareScreenshots", () => {
  const cwd = process.cwd();
  let dir;

  before(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "hmb-compare-"));
    process.chdir(dir);
    for (const type of ["before", "after"]) {
      await writePng(path.join(screenshotDir(site.name, date, type), screenshotFileName("/", "mobile")));
    }
    // Only before: the update broke the page
    await writePng(path.join(screenshotDir(site.name, date, "before"), screenshotFileName("/gone/", "mobile")));
  });
  after(async () => {
    process.chdir(cwd);
    await rm(dir, { recursive: true, force: true });
  });

  it("flags a page missing after the update, not one captured on neither side", async () => {
    const comparison = await compareScreenshots(site, { date });
    assert.equal(comparison.status, "Fail");
    assert.deepEqual(comparison.diffPages, ["/gone/"]);
    assert.deepEqual(comparison.unavailablePages, ["/missing/"]);
    assert.deepEqual(comparison.details["/gone/"].mobile, { hasProblem: true, reason: "missing", side: "after" });
    assert.equal(comparison.details["/missing/"].mobile.hasProblem, false);

    const report = generateFullReport({ site, date, comparison: { ...comparison, before: "build" } });
    assert.match(report, /no screenshot after the update/);
    assert.match(report, /## ⚠️ Pages not checked\n\nCaptured neither before nor after the update \(missing page\?\):\n\n- \/missing\//);
    assert.match(report, /Check `website.pages` of `datas\/others\/demo.yml`/);
    assert.match(report, /Compared with: the branch built before the update/);
    const saved = JSON.parse(await readFile(path.join(screenshotDir(site.name, date, "compare"), "result.json"), "utf8"));
    assert.deepEqual(saved.unavailablePages, ["/missing/"]);
  });
});

describe("findOpenPullRequest", () => {
  const pull = (number, ref) => ({ number, html_url: `https://github.com/o/demo/pull/${number}`, created_at: "2026-12-13T15:51:00Z", head: { ref } });
  const octokit = (result) => ({
    rest: {
      pulls: {
        list: async (params) => {
          assert.deepEqual(params, { owner: "o", repo: "demo", state: "open", base: "main", per_page: 100 });
          if (result instanceof Error) throw result;
          return { data: result };
        },
      },
    },
  });

  it("finds the oldest open pull request of a module update, ignoring the others", async () => {
    const open = await findOpenPullRequest(site, {
      octokit: octokit([pull(9, "feature/x"), pull(8, "mods-update-2026-12-13-2"), pull(7, "mods-update-2026-11-01-1")]),
    });
    assert.deepEqual(open, { number: 7, url: "https://github.com/o/demo/pull/7", createdAt: "2026-12-13T15:51:00Z" });
    assert.equal(await findOpenPullRequest(site, { octokit: octokit([pull(9, "feature/x")]) }), null);
  });

  it("lets the site be updated when the pull requests cannot be read", async () => {
    assert.equal(await findOpenPullRequest(site, { octokit: octokit(new Error("Bad credentials")) }), null);
  });
});

describe("report and notification of the module changes", () => {
  const modules = [
    {
      path: "github.com/hugolify/hugolify-theme-bootstrap",
      before: "v1.36.0",
      after: "v1.41.1",
      compareUrl: "https://github.com/hugolify/hugolify-theme-bootstrap/compare/v1.36.0...v1.41.1",
      breaking: [{ tag: "v1.37.0", url: "https://github.com/r/v1.37.0", lines: ["Breaking for sites that relied on the font."] }],
    },
    { path: "github.com/gohugoio/hugo-mod-jslibs-dist/popperjs/v2", before: "v2.1", after: "v2.2" },
  ];

  it("links the changes and lists the breaking releases", () => {
    const table = generateModulesSection(modules);
    assert.match(table, /\| Module \| Before \| After \| Changes \|/);
    assert.match(table, /\| v1\.41\.1 \| \[diff\]\(https:\/\/github\.com\/hugolify\/hugolify-theme-bootstrap\/compare\/v1\.36\.0\.\.\.v1\.41\.1\) ⚠️ breaking \|/);
    assert.match(table, /popperjs\/v2` \| v2\.1 \| v2\.2 \|  \|/);
    assert.doesNotMatch(generateModulesSection([modules[1]]), /Changes/);

    const section = generateBreakingSection(modules);
    assert.match(section, /^## ⚠️ Breaking changes/);
    assert.match(section, /\[v1\.37\.0\]\(https:\/\/github\.com\/r\/v1\.37\.0\)\n\n- Breaking for sites that relied on the font\./);
    assert.equal(generateBreakingSection([modules[1]]), "");
  });

  it("notifies the breaking changes and the pages not checked", () => {
    const payload = buildNotificationPayload({ site, status: "OK", updatedModules: modules, unavailablePages: ["/missing/"] });
    const fields = Object.fromEntries(payload.fields.map((field) => [field.name, field.value]));
    assert.equal(fields["⚠️ Breaking changes announced"], "github.com/hugolify/hugolify-theme-bootstrap: v1.37.0");
    assert.equal(fields["⚠️ Pages not checked (captured neither before nor after)"], "/missing/");
  });

  it("explains a postponed update", () => {
    const report = generateTraceReport({ site, date, status: "Pending", prUrl: "https://github.com/o/demo/pull/7" });
    assert.match(report, /⏳ Update postponed: the pull request of a previous update is still open \(https:\/\/github\.com\/o\/demo\/pull\/7\)\./);
  });
});
