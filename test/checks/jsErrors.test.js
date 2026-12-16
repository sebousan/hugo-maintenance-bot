import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { jsErrors, normalizeMessage } from "../../src/checks/jsErrors.js";

describe("checks/jsErrors", () => {
  it("lists only the errors that appeared with the update", () => {
    const problems = jsErrors.compare(["old error"], ["old error", "TypeError: x is undefined"]);
    assert.deepEqual(problems, [{ key: "", detail: "TypeError: x is undefined" }]);
  });

  it("is not compared with the live site", () => {
    assert.equal(jsErrors.liveComparable, false);
  });

  it("removes the origin so both local builds match", () => {
    assert.equal(normalizeMessage("Error at http://127.0.0.1:51234/js/main.js:3", "http://127.0.0.1:51234"), "Error at /js/main.js:3");
    assert.equal(normalizeMessage("Error at http://localhost:8001/a.js", "http://127.0.0.1:9"), "Error at /a.js");
  });
});
