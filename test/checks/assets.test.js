import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assetKey, assets } from "../../src/checks/assets.js";

describe("checks/assets", () => {
  it("keys an asset by its path, without origin, query nor fingerprint", () => {
    assert.equal(assetKey("http://127.0.0.1:4000/css/main.4f2a9c81d0.css?v=2"), "/css/main.*.css");
    assert.equal(assetKey("https://www.example.com/js/app.js"), "/js/app.js");
  });

  it("flags a file that fails only after the update", () => {
    const before = [{ key: "/css/main.*.css", type: "stylesheet", reason: "HTTP 404" }];
    const after = [
      { key: "/css/main.*.css", type: "stylesheet", reason: "HTTP 404" },
      { key: "/fonts/inter.woff2", type: "font", reason: "HTTP 404" },
    ];
    assert.deepEqual(assets.compare(before, after), [{ key: "/fonts/inter.woff2", detail: "font: HTTP 404" }]);
  });

  it("finds nothing when no file fails", () => {
    assert.deepEqual(assets.compare([], []), []);
  });
});
