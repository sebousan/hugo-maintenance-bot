import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { run, safeEnv, summarizeStderr } from "../src/utils/exec.js";
import { gitAuthEnv } from "../src/utils/git/git.js";
import { redact } from "../src/utils/logger.js";

const TOKEN = "fake-token-for-tests-0123456789";

describe("secrets", () => {
  let saved;
  beforeEach(() => {
    saved = { ...process.env };
    Object.assign(process.env, {
      GH_TOKEN: TOKEN,
      DISCORD_WEBHOOK_URL: "https://discord.com/api/webhooks/1/secret",
      ...gitAuthEnv(TOKEN),
    });
  });
  afterEach(() => {
    process.env = saved;
  });

  it("strips tokens, webhooks and git credentials from third-party environments", () => {
    const env = safeEnv({ EXTRA: "1" });
    assert.equal(env.GH_TOKEN, undefined);
    assert.equal(env.DISCORD_WEBHOOK_URL, undefined);
    assert.equal(env.GIT_CONFIG_VALUE_0, undefined);
    assert.equal(env.PATH, process.env.PATH);
    assert.equal(env.EXTRA, "1");
  });

  it("never puts the token in clear in git's environment", () => {
    const env = gitAuthEnv(TOKEN);
    assert.ok(!Object.values(env).some((value) => value.includes(TOKEN)));
  });

  it("masks secrets in log messages", () => {
    assert.equal(redact(`git clone https://${TOKEN}@github.com/x`), "git clone https://***@github.com/x");
  });
});

describe("run", () => {
  it("never goes through a shell: metacharacters stay plain arguments", async () => {
    assert.equal(await run("echo", ["$(whoami); rm -rf /"]), "$(whoami); rm -rf /");
  });

  it("explains a failure with the error lines of stderr, without the stack trace", async () => {
    const script = 'console.error("WARN  noise\\npanic: POSTCSS: failed\\ngoroutine 1 [running]:"); process.exit(2)';
    await assert.rejects(run(process.execPath, ["-e", script], { stream: true }), /exit code 2\): panic: POSTCSS: failed$/);
  });

  it("summarizes stderr", () => {
    assert.equal(summarizeStderr("a\nb\nERROR something broke\nstack"), "ERROR something broke");
  });

  it("shortens module cache paths and keeps the cause at the end of long lines", () => {
    const chain = Array.from({ length: 40 }, (_, i) => `"/home/runner/go/pkg/mod/github.com/x/y@v1.0.0/layouts/p${i}.html:1:2": execute failed`);
    const summary = summarizeStderr(`Error: error building site: ${chain.join(": ")}: can't evaluate field fields`);
    assert.ok(summary.length <= 600);
    assert.match(summary, /^Error: error building site: "github\.com\/x\/y@v1\.0\.0\/layouts\/p0\.html/);
    assert.match(summary, /can't evaluate field fields$/);
    assert.doesNotMatch(summary, /\/home\/runner/);
  });

  it("captures errors printed on stdout by a failing command", async () => {
    await assert.rejects(
      run(process.execPath, ["-e", "console.log('Error: printed on stdout'); process.exit(3)"], { stream: true }),
      /failed \(exit code 3\): Error: printed on stdout/,
    );
  });
});
