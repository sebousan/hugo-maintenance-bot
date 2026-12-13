import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pageSlug, screenshotUrl } from "../src/utils/paths.js";
import { resolveRequestPath } from "../src/utils/staticServer.js";

describe("pageSlug", () => {
  it("keeps the historical names of top-level pages", () => {
    assert.equal(pageSlug("/"), "home");
    assert.equal(pageSlug("/services/"), "services");
  });

  it("separates nested segments instead of gluing them", () => {
    assert.equal(pageSlug("/a/b/"), "a-b");
  });

  it("never produces path separators or dots", () => {
    assert.equal(pageSlug("/../etc/passwd"), "etc-passwd");
  });
});

describe("screenshotUrl", () => {
  it("builds the public URL", () => {
    assert.equal(
      screenshotUrl("site", "2026-12-12", "before", "/contact/", "mobile"),
      "/images/screenshots/site/2026-12-12/before/contact_mobile.png"
    );
  });
});

describe("resolveRequestPath", () => {
  const root = "/tmp/site/public";

  it("resolves files inside the root, ignoring the query string", () => {
    assert.equal(resolveRequestPath(root, "/css/main.css?v=1"), "/tmp/site/public/css/main.css");
    assert.equal(resolveRequestPath(root, "/caf%C3%A9/"), "/tmp/site/public/café");
  });

  it("refuses to escape the root with encoded slashes", () => {
    assert.equal(resolveRequestPath(root, "/..%2F..%2Fetc/passwd"), null);
    assert.equal(resolveRequestPath(root, "/..%2Fpublic-evil/x"), null);
  });

  it("keeps encoded dot segments inside the root (the URL parser resolves them)", () => {
    assert.equal(resolveRequestPath(root, "/%2e%2e/public-evil/x"), "/tmp/site/public/public-evil/x");
  });
});
