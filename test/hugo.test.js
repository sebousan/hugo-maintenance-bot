import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, afterEach, before, describe, it } from "node:test";
import { assetCandidates, installHugo, parseChecksums, resolveHugo } from "../src/utils/toolchain/hugo.js";

describe("assetCandidates", () => {
  it("prefers the extended edition, per platform", () => {
    assert.deepEqual(assetCandidates("0.146.4", "linux", "x64"), [
      "hugo_extended_0.146.4_linux-amd64.tar.gz",
      "hugo_0.146.4_linux-amd64.tar.gz",
    ]);
    assert.equal(assetCandidates("0.172.0", "linux", "arm64")[0], "hugo_extended_0.172.0_linux-arm64.tar.gz");
    assert.deepEqual(assetCandidates("0.170.0", "darwin", "arm64").slice(2), [
      "hugo_extended_0.170.0_darwin-universal.pkg",
      "hugo_0.170.0_darwin-universal.pkg",
    ]);
    assert.deepEqual(assetCandidates("0.146.4", "win32", "x64"), []);
  });
});

describe("parseChecksums", () => {
  it("reads sha256sum lines", () => {
    const sum = "a".repeat(64);
    const checksums = parseChecksums(`${sum}  hugo_0.146.4_linux-amd64.tar.gz\n\nnot a line\n${"B".repeat(64)} *x.pkg\n`);
    assert.equal(checksums.get("hugo_0.146.4_linux-amd64.tar.gz"), sum);
    assert.equal(checksums.get("x.pkg"), "b".repeat(64));
    assert.equal(checksums.size, 2);
  });
});

describe("installHugo", { skip: assetCandidates("0.0.0").length === 0 && "no Hugo release for this platform" }, () => {
  const version = "0.146.4";
  const realFetch = globalThis.fetch;
  let dir;
  let archive;
  let requests;

  /** Serves a fake release: a "hugo" script printing its version, and its checksums */
  function serveRelease({ checksum } = {}) {
    const asset = assetCandidates(version)[0];
    const sum = checksum ?? createHash("sha256").update(archive).digest("hex");
    globalThis.fetch = async (url) => {
      requests.push(url);
      if (url.endsWith("_checksums.txt")) return new Response(`${sum}  ${asset}\n`);
      if (url.endsWith(`/${asset}`)) return new Response(archive);
      return new Response("", { status: 404 });
    };
  }

  before(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "hmb-hugo-"));
    await writeFile(path.join(dir, "hugo"), `#!/bin/sh\necho "hugo v${version}-test linux/amd64"\n`, { mode: 0o755 });
    execFileSync("tar", ["-czf", path.join(dir, "release.tar.gz"), "-C", dir, "hugo"]);
    archive = await readFile(path.join(dir, "release.tar.gz"));
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    requests = [];
  });
  after(() => rm(dir, { recursive: true, force: true }));

  it("downloads, checks and caches the binary", async () => {
    requests = [];
    serveRelease();
    const cacheDir = path.join(dir, "cache-ok");
    const bin = await installHugo(version, { cacheDir });

    assert.equal(bin, path.join(cacheDir, version, "hugo"));
    assert.match(execFileSync(bin, ["version"], { encoding: "utf8" }), /v0\.146\.4/);
    assert.equal(requests.length, 2);
    assert.ok(requests.every((url) => url.startsWith(`https://github.com/gohugoio/hugo/releases/download/v${version}/`)));

    await installHugo(version, { cacheDir });
    assert.equal(requests.length, 2, "served from the cache");
    assert.deepEqual(await readdir(cacheDir), [version], "no work folder left");
  });

  it("refuses an archive that does not match its checksum", async () => {
    requests = [];
    serveRelease({ checksum: "0".repeat(64) });
    const cacheDir = path.join(dir, "cache-bad");
    await assert.rejects(installHugo(version, { cacheDir }), /Checksum mismatch/);
    assert.deepEqual(await readdir(cacheDir), []);
  });

  it("rejects a malformed version without any request", async () => {
    requests = [];
    serveRelease();
    await assert.rejects(installHugo("latest", { cacheDir: path.join(dir, "cache-x") }), /Invalid Hugo version/);
    await assert.rejects(installHugo("0.146.4/../x", { cacheDir: path.join(dir, "cache-x") }), /Invalid Hugo version/);
    assert.equal(requests.length, 0);
  });
});

describe("resolveHugo", () => {
  it("uses the hugo of the PATH when nothing is pinned or when asked to", async () => {
    assert.equal((await resolveHugo(null)).bin, "hugo");
    const system = await resolveHugo("0.146.4", { systemHugo: true });
    assert.equal(system.bin, "hugo");
    assert.equal(system.pinned, false);
  });
});
