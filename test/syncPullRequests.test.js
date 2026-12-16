import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { syncPullRequests } from "../src/steps/syncPullRequests.js";
import { buildNotificationPayload } from "../src/utils/notifiers/message.js";
import { parsePullRequestUrl, readFrontMatter, setFrontMatter } from "../src/utils/report/reports.js";

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();

async function write(file, content) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
}

const report = (fields, body = "## Problematic pages\n\n- /\n") =>
  `---\ntitle: "Module update (December 13, 2026)"\ndate: 2026-12-13T15:51:47.562Z\n${fields}---\n\n${body}`;

/** GitHub client answering from a table: "owner/repo#number" → pull request, or an Error to throw */
const fakeOctokit = (pulls) => ({
  rest: {
    pulls: {
      get: async ({ owner, repo, pull_number: number }) => {
        const pull = pulls[`${owner}/${repo}#${number}`];
        if (pull instanceof Error) throw pull;
        return { data: pull };
      },
    },
  },
});

describe("reports", () => {
  it("parses GitHub pull request URLs only", () => {
    assert.deepEqual(parsePullRequestUrl("https://github.com/sebousan/uncinq.dev/pull/3"), {
      owner: "sebousan",
      repo: "uncinq.dev",
      number: 3,
    });
    assert.equal(parsePullRequestUrl("https://gitlab.com/o/r/-/merge_requests/3"), null);
    assert.equal(parsePullRequestUrl("https://github.com/o/r/pull/3/files"), null);
    assert.equal(parsePullRequestUrl(undefined), null);
  });

  it("sets front matter values, keeping the others, their order and the body", () => {
    const text = report("status: Fail\nmodules: 6\npullRequest: https://github.com/o/r/pull/7\n");
    const updated = setFrontMatter(text, { resolution: "merged", resolvedAt: "2026-12-14T09:00:00Z" });

    assert.equal(
      updated,
      report(
        "status: Fail\nmodules: 6\npullRequest: https://github.com/o/r/pull/7\n" +
          "resolution: merged\nresolvedAt: 2026-12-14T09:00:00Z\n"
      )
    );
    assert.equal(readFrontMatter(updated).resolution, "merged");
    assert.throws(() => setFrontMatter("no front matter", { a: 1 }), /No front matter/);
  });
});

describe("syncPullRequests", () => {
  const cwd = process.cwd();
  const env = { GIT_CONFIG_GLOBAL: "", GIT_CONFIG_NOSYSTEM: "1", GIT_USER_NAME: "Bot", GIT_USER_EMAIL: "bot@example.com" };
  const saved = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  const pulls = {
    "o/merged#1": { state: "closed", merged_at: "2026-12-14T09:00:00Z", closed_at: "2026-12-14T09:00:00Z" },
    "o/closed#2": { state: "closed", merged_at: null, closed_at: "2026-12-15T10:00:00Z" },
    "o/open#3": { state: "open", merged_at: null, closed_at: null },
    "o/broken#4": new Error("Not Found"),
  };
  let dir;
  let remote;
  let work;

  before(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "hmb-sync-"));
    Object.assign(process.env, env, { GIT_CONFIG_GLOBAL: path.join(dir, "no-gitconfig") });

    remote = path.join(dir, "remote.git");
    work = path.join(dir, "work");
    git(dir, "init", "-q", "--bare", "--initial-branch=main", remote);
    git(dir, "clone", "-q", remote, work);

    const reports = path.join(work, "content", "websites");
    await write(path.join(reports, "merged", "_index.md"), "---\ntitle: Merged\n---\n");
    await write(path.join(reports, "merged", "2026-12-13.md"), report("status: Fail\npullRequest: https://github.com/o/merged/pull/1\n"));
    await write(path.join(reports, "closed", "2026-12-13.md"), report("status: Fail\npullRequest: https://github.com/o/closed/pull/2\n"));
    await write(path.join(reports, "open", "2026-12-13.md"), report("status: Fail\npullRequest: https://github.com/o/open/pull/3\n"));
    await write(path.join(reports, "broken", "2026-12-13.md"), report("status: Fail\npullRequest: https://github.com/o/broken/pull/4\n"));
    // Written by bot < 2: the pull request URL is only in the body
    await write(path.join(reports, "legacy", "2025-11-17.md"), report("status: Fail\n", "## Pull request\n\nhttps://github.com/o/merged/pull/1 (open)\n"));
    // Not followed up: merged by the bot, already resolved, no pull request
    await write(path.join(reports, "ok", "2026-12-13.md"), report("status: OK\npullRequest: https://github.com/o/merged/pull/1\n"));
    await write(path.join(reports, "done", "2026-12-01.md"), report("status: Fail\npullRequest: https://github.com/o/closed/pull/2\nresolution: closed\n"));
    await write(path.join(reports, "error", "2026-12-13.md"), report("status: Error\n"));
    git(work, "add", ".");
    git(work, "-c", "user.name=Other", "-c", "user.email=other@example.com", "commit", "-q", "-m", "reports");
    git(work, "push", "-q", "origin", "main");
    process.chdir(work);
  });

  after(async () => {
    process.chdir(cwd);
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(dir, { recursive: true, force: true });
  });

  it("records merged and closed pull requests in their reports, without pushing in a dry run", async () => {
    const sites = [{ name: "merged", title: "Merged site", version: "v2" }];
    const results = await syncPullRequests({ sites, dryRun: true, octokit: fakeOctokit(pulls) });

    const byName = Object.fromEntries(results.map((result) => [result.site.name, result]));
    assert.deepEqual(Object.keys(byName).sort(), ["broken", "closed", "legacy", "merged", "open"]);
    assert.equal(byName.legacy.status, "Fixed");
    assert.equal(byName.legacy.prUrl, "https://github.com/o/merged/pull/1");
    assert.equal(byName.merged.status, "Fixed");
    assert.equal(byName.merged.site.title, "Merged site");
    assert.equal(byName.closed.status, "Closed");
    assert.equal(byName.open.status, "Open");
    assert.equal(byName.broken.status, "Error");
    assert.match(byName.broken.error, /#4 not followed up: Not Found/);

    const merged = await readFile("content/websites/merged/2026-12-13.md", "utf8");
    assert.match(merged, /^resolution: merged\nresolvedAt: 2026-12-14T09:00:00Z$/m);
    assert.match(merged, /## Problematic pages/);
    assert.match(await readFile("content/websites/closed/2026-12-13.md", "utf8"), /^resolution: closed$/m);
    assert.doesNotMatch(await readFile("content/websites/open/2026-12-13.md", "utf8"), /resolution/);
    assert.doesNotMatch(await readFile("content/websites/broken/2026-12-13.md", "utf8"), /resolution/);
    const legacy = await readFile("content/websites/legacy/2025-11-17.md", "utf8");
    assert.match(legacy, /^status: Fail\npullRequest: https:\/\/github\.com\/o\/merged\/pull\/1\nresolution: merged\n/m);
    assert.match(legacy, /\(open\)\n$/, "body untouched");
    assert.equal(git(work, "status", "--porcelain").split("\n").length, 3, "nothing committed");
  });

  it("pushes the resolved reports in one commit, then finds nothing left to resolve", async () => {
    git(work, "checkout", "-q", "--", ".");
    const results = await syncPullRequests({ octokit: fakeOctokit(pulls) });
    assert.equal(results.filter((result) => result.reportError).length, 0);

    assert.equal(git(remote, "log", "-1", "--format=%an|%s"), "Bot|chore: follow up pull requests (closed #2, legacy #1, merged #1)");
    assert.equal(
      git(remote, "show", "--name-only", "--format=", "HEAD"),
      "content/websites/closed/2026-12-13.md\ncontent/websites/legacy/2025-11-17.md\ncontent/websites/merged/2026-12-13.md"
    );

    const again = await syncPullRequests({ octokit: fakeOctokit(pulls) });
    assert.deepEqual(again.map((result) => result.status).sort(), ["Error", "Open"]);
  });
});

describe("notification of a followed up pull request", () => {
  const site = { name: "demo", title: "Demo", version: "v2" };
  const prUrl = "https://github.com/o/r/pull/7";

  it("is green when merged, red when closed", () => {
    const fixed = buildNotificationPayload({ site, status: "Fixed", prUrl, merged: true });
    assert.equal(fixed.isFail, false);
    assert.match(fixed.title, /^✅ Demo/);
    assert.match(fixed.fields[0].value, /pull request merged/);

    const closed = buildNotificationPayload({ site, status: "Closed", prUrl, merged: false });
    assert.equal(closed.isFail, true);
    assert.match(closed.fields[0].value, /closed without merging/);
  });
});
