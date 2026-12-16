import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isCI } from "../src/utils/ci.js";
import { selectSites } from "../src/utils/config/websites.js";

const auto = { name: "auto", autoUpdate: true };
const manual = { name: "manual", autoUpdate: false };
const names = ({ toProcess, skipped }) => ({
  toProcess: toProcess.map((site) => site.name),
  skipped: skipped.map((site) => site.name),
});

describe("selectSites", () => {
  it("leaves autoUpdate: false out of runs on every site or on a group", () => {
    for (const scope of ["all", "group"]) {
      for (const ci of [false, true]) {
        assert.deepEqual(names(selectSites([auto, manual], { scope, ci })), { toProcess: ["auto"], skipped: ["manual"] });
      }
    }
  });

  it("processes a site targeted by name locally, never in CI", () => {
    assert.deepEqual(names(selectSites([manual], { scope: "site", ci: false })), { toProcess: ["manual"], skipped: [] });
    assert.deepEqual(names(selectSites([manual], { scope: "site", ci: true })), { toProcess: [], skipped: ["manual"] });
    assert.deepEqual(names(selectSites([auto], { scope: "site", ci: true })), { toProcess: ["auto"], skipped: [] });
  });
});

describe("isCI", () => {
  it("detects GitHub Actions and the CI variable", () => {
    assert.equal(isCI({ GITHUB_ACTIONS: "true" }), true);
    assert.equal(isCI({ CI: "true" }), true);
    assert.equal(isCI({ CI: "1" }), true);
    assert.equal(isCI({ CI: "false" }), false);
    assert.equal(isCI({}), false);
  });
});
