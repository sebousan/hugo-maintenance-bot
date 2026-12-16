import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeSite } from "../src/utils/config/validateSite.js";

const source = { group: "subscribers", file: "datas/subscribers/site.yml" };
const valid = () => ({
  name: "miriamlasserre",
  title: "Miriam Lasserre",
  version: "v1",
  repository: { repo: "sebousan/miriamlasserre" },
  website: { url: "https://www.miriamlasserre.com", pages: ["/", "/services/"] },
  screenshots: ["mobile", "laptop"],
});

describe("normalizeSite", () => {
  it("accepts an optional netlify.siteId, and rejects one that could break the API URL", () => {
    assert.equal(normalizeSite({ ...valid(), netlify: { siteId: "3f6c1b2a-1d2e-4f5a-9b8c-0d1e2f3a4b5c" } }, source).netlify.siteId, "3f6c1b2a-1d2e-4f5a-9b8c-0d1e2f3a4b5c");
    assert.throws(() => normalizeSite({ ...valid(), netlify: { siteId: "../forms?x=1" } }, source), /netlify\.siteId/);
  });

  it("fills in defaults", () => {
    const site = normalizeSite({ ...valid(), screenshots: undefined, title: undefined }, source);
    assert.equal(site.group, "subscribers");
    assert.equal(site.title, "miriamlasserre");
    assert.equal(site.repository.branch, "main");
    assert.equal(site.repository.provider, "github");
    assert.deepEqual(site.screenshots, ["mobile", "tablet", "laptop"]);
  });

  it("accepts `version: 2` as v2", () => {
    assert.equal(normalizeSite({ ...valid(), version: 2 }, source).version, "v2");
  });

  it("enables autoUpdate by default and keeps an explicit false", () => {
    assert.equal(normalizeSite(valid(), source).autoUpdate, true);
    assert.equal(normalizeSite({ ...valid(), autoUpdate: false }, source).autoUpdate, false);
  });

  const invalid = {
    "a name escaping the folder": { name: "../etc" },
    "a repo with dots only": { repository: { repo: "../.." } },
    "a branch starting with a dash": { repository: { repo: "a/b", branch: "--upload-pack=evil" } },
    "a non-http url": { website: { url: "file:///etc/passwd" } },
    "a page without leading slash": { website: { url: "https://x.com", pages: ["contact"] } },
    "a protocol-relative page": { website: { url: "https://x.com", pages: ["//evil.com/"] } },
    "a page going up": { website: { url: "https://x.com", pages: ["/a/../../b/"] } },
    "an unknown device": { screenshots: ["watch"] },
    "an unknown version": { version: "next" },
    "an unsupported provider": { repository: { repo: "a/b", provider: "gitlab" } },
    "a non-boolean autoUpdate": { autoUpdate: "no" },
  };

  for (const [label, override] of Object.entries(invalid)) {
    it(`rejects ${label}`, () => {
      assert.throws(() => normalizeSite({ ...valid(), ...override }, source));
    });
  }
});
