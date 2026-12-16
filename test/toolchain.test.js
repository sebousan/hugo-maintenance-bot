import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { differentMinor, parseNetlifyVersions } from "../src/utils/toolchain/toolchain.js";

describe("parseNetlifyVersions", () => {
  it("reads the versions of [build.environment]", () => {
    const toml = `
[build]
  command = "yarn build"

[build.environment]
  DART_SASS_VERSION = "1.109.0"
  GO_VERSION = "1.24.2"
  HUGO_VERSION = "0.146.4"

[context.deploy-preview.environment]
  HUGO_VERSION = "0.170.0"
`;
    assert.deepEqual(parseNetlifyVersions(toml), { hugo: "0.146.4", go: "1.24.2", sass: "1.109.0" });
  });

  it("falls back on another section, strips a leading v and handles single quotes", () => {
    const toml = `[context.production.environment]\nHUGO_VERSION = 'v0.158.0'\n`;
    assert.deepEqual(parseNetlifyVersions(toml), { hugo: "0.158.0", go: null, sass: null });
  });

  it("returns nulls without netlify.toml or pinned versions", () => {
    const none = { hugo: null, go: null, sass: null };
    assert.deepEqual(parseNetlifyVersions(""), none);
    assert.deepEqual(parseNetlifyVersions('HUGO_VERSION = "latest"'), none);
  });
});

describe("differentMinor", () => {
  it("compares major.minor only", () => {
    assert.equal(differentMinor("0.146.4", "0.165.0"), true);
    assert.equal(differentMinor("0.165.0", "0.165.2"), false);
    assert.equal(differentMinor(null, "0.165.0"), false);
  });
});
