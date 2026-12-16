import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, afterEach, before, describe, it } from "node:test";
import { fetchDigests, installDartSass, resolveDartSass, sassAsset } from "../src/utils/toolchain/sass.js";

describe("sassAsset", () => {
  it("names the archive of each supported platform", () => {
    assert.equal(sassAsset("1.109.0", "linux", "x64"), "dart-sass-1.109.0-linux-x64.tar.gz");
    assert.equal(sassAsset("1.109.0", "linux", "arm64"), "dart-sass-1.109.0-linux-arm64.tar.gz");
    assert.equal(sassAsset("1.109.0", "darwin", "arm64"), "dart-sass-1.109.0-macos-arm64.tar.gz");
    assert.equal(sassAsset("1.109.0", "win32", "x64"), null);
    assert.equal(sassAsset("1.109.0", "linux", "ia32"), null);
  });
});

describe("installDartSass", { skip: !sassAsset("0.0.0") && "no Dart Sass release for this platform" }, () => {
  const version = "1.109.0";
  const realFetch = globalThis.fetch;
  const realToken = process.env.GH_TOKEN;
  let dir;
  let archive;
  let requests;

  /** Serves a fake release: its metadata on the GitHub API, and a "sass" script printing its version */
  function serveRelease({ digest = `sha256:${createHash("sha256").update(archive).digest("hex")}` } = {}) {
    const asset = sassAsset(version);
    globalThis.fetch = async (url, options = {}) => {
      requests.push({ url, auth: options.headers?.Authorization ?? null });
      if (url === `https://api.github.com/repos/sass/dart-sass/releases/tags/${version}`) {
        return Response.json({ assets: [{ name: asset, digest }, { name: "other.zip", digest: null }] });
      }
      if (url === `https://github.com/sass/dart-sass/releases/download/${version}/${asset}`) return new Response(archive);
      return new Response("", { status: 404 });
    };
  }

  before(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "hmb-sass-"));
    const release = path.join(dir, "release");
    await mkdir(path.join(release, "dart-sass", "src"), { recursive: true });
    await writeFile(path.join(release, "dart-sass", "sass"), `#!/bin/sh\necho "${version}"\n`, { mode: 0o755 });
    await writeFile(path.join(release, "dart-sass", "src", "sass.snapshot"), "");
    execFileSync("tar", ["-czf", path.join(dir, "release.tar.gz"), "-C", release, "dart-sass"]);
    archive = await readFile(path.join(dir, "release.tar.gz"));
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    if (realToken === undefined) delete process.env.GH_TOKEN;
    else process.env.GH_TOKEN = realToken;
  });
  after(() => rm(dir, { recursive: true, force: true }));

  it("downloads, checks and caches the whole dart-sass folder", async () => {
    requests = [];
    serveRelease();
    const cacheDir = path.join(dir, "cache-ok");
    const sassDir = await installDartSass(version, { cacheDir });

    assert.equal(sassDir, path.join(cacheDir, version));
    assert.equal(execFileSync(path.join(sassDir, "sass"), ["--version"], { encoding: "utf8" }).trim(), version);
    assert.deepEqual((await readdir(sassDir)).sort(), ["sass", "src"]);
    assert.equal(requests.length, 2);

    await installDartSass(version, { cacheDir });
    assert.equal(requests.length, 2, "served from the cache");
    assert.deepEqual(await readdir(cacheDir), [version], "no work folder left");
  });

  it("sends the token to the GitHub API only, never to the download", async () => {
    requests = [];
    process.env.GH_TOKEN = "test-token";
    serveRelease();
    await installDartSass(version, { cacheDir: path.join(dir, "cache-token") });

    const [api, file] = requests;
    assert.equal(api.auth, "Bearer test-token");
    assert.equal(file.auth, null);
  });

  it("refuses an archive that does not match its digest", async () => {
    requests = [];
    serveRelease({ digest: `sha256:${"0".repeat(64)}` });
    const cacheDir = path.join(dir, "cache-bad");
    await assert.rejects(installDartSass(version, { cacheDir }), /Checksum mismatch/);
    assert.deepEqual(await readdir(cacheDir), []);
  });

  it("refuses a release without a recorded digest", async () => {
    requests = [];
    serveRelease({ digest: null });
    await assert.rejects(installDartSass(version, { cacheDir: path.join(dir, "cache-none") }), /No SHA-256 recorded/);
    assert.equal(requests.length, 1, "nothing downloaded");
  });

  it("rejects a malformed version without any request", async () => {
    requests = [];
    serveRelease();
    await assert.rejects(installDartSass("latest", { cacheDir: path.join(dir, "cache-x") }), /Invalid Dart Sass version/);
    await assert.rejects(installDartSass("1.109.0/../x", { cacheDir: path.join(dir, "cache-x") }), /Invalid Dart Sass/);
    assert.equal(requests.length, 0);
  });
});

describe("fetchDigests", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("keeps the well-formed sha256 digests only", async () => {
    const sum = "A".repeat(64);
    globalThis.fetch = async () =>
      Response.json({ assets: [{ name: "a.tar.gz", digest: `sha256:${sum}` }, { name: "b.tar.gz", digest: "md5:x" }, { name: "c" }] });
    const digests = await fetchDigests("1.109.0");
    assert.deepEqual([...digests], [["a.tar.gz", "a".repeat(64)]]);
  });
});

describe("resolveDartSass", () => {
  it("leaves the PATH alone when nothing is pinned", async () => {
    assert.equal(await resolveDartSass(null), null);
  });

  it("falls back on the sass of the PATH when the pinned version cannot be installed", async () => {
    assert.equal(await resolveDartSass("not-a-version"), null);
  });
});
