import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { commitMaintenance } from "../src/steps/commitMaintenance.js";

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
/** Commits of "someone else": identity given on the command line only */
const gitAs = (cwd, ...args) => git(cwd, "-c", "user.name=Other", "-c", "user.email=other@example.com", ...args);

async function write(file, content) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
}

describe("commitMaintenance", () => {
  const cwd = process.cwd();
  const env = { GIT_CONFIG_GLOBAL: "", GIT_CONFIG_NOSYSTEM: "1", GIT_USER_NAME: "Bot", GIT_USER_EMAIL: "bot@example.com" };
  const saved = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  let dir;
  let remote;
  let work;
  let other;

  before(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "hmb-commit-"));
    // Like a CI runner: no global or system git config, so no identity but the bot's
    Object.assign(env, { GIT_CONFIG_GLOBAL: path.join(dir, "no-gitconfig") });
    Object.assign(process.env, env);

    remote = path.join(dir, "remote.git");
    other = path.join(dir, "other");
    work = path.join(dir, "work");
    git(dir, "init", "-q", "--bare", "--initial-branch=main", remote);
    git(dir, "clone", "-q", remote, other);
    await write(path.join(other, "README.md"), "maintenance\n");
    gitAs(other, "add", ".");
    gitAs(other, "commit", "-qm", "init");
    git(other, "push", "-q", "origin", "main");

    // Shallow clone, like actions/checkout; git must not guess an identity from the machine
    git(dir, "clone", "-q", "--depth=1", `file://${remote}`, work);
    git(work, "config", "user.useConfigOnly", "true");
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

  it("rebases on a commit pushed meanwhile, with the bot identity only", async () => {
    await write(path.join(work, "content/websites/demo/2026-12-13.md"), "report\n");
    await write(path.join(other, "README.md"), "pushed during the run\n");
    gitAs(other, "commit", "-qam", "concurrent push");
    git(other, "push", "-q", "origin", "main");

    assert.equal(await commitMaintenance({ name: "demo" }, "2026-12-13"), true);
    assert.deepEqual(git(remote, "log", "-2", "--format=%s|%an|%cn").split("\n"), [
      "chore: maintenance report for demo (2026-12-13)|Bot|Bot",
      "concurrent push|Other|Other",
    ]);
  });

  it("never leaves a rebase in progress when it cannot succeed", async () => {
    git(other, "pull", "-q", "--rebase", "origin", "main");
    await write(path.join(other, "content/websites/clash/2026-12-13.md"), "theirs\n");
    gitAs(other, "add", ".");
    gitAs(other, "commit", "-qm", "conflicting report");
    git(other, "push", "-q", "origin", "main");
    await write(path.join(work, "content/websites/clash/2026-12-13.md"), "ours\n");

    await assert.rejects(commitMaintenance({ name: "clash" }, "2026-12-13", { attempts: 2 }));
    const gitDir = path.join(work, ".git");
    assert.ok(!existsSync(path.join(gitDir, "rebase-merge")), "no rebase in progress");
    assert.ok(!existsSync(path.join(gitDir, "rebase-apply")), "no rebase in progress");
    assert.ok(!existsSync(path.join(gitDir, "CHERRY_PICK_HEAD")), "no cherry-pick in progress");
  });
});
