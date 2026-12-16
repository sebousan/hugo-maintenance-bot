import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { generateFullReport } from "../src/utils/report/markdownGenerator.js";

const site = {
  name: "example-site",
  locale: "fr-FR",
  website: { pages: ["/", "/works/"] },
  screenshots: ["mobile", "laptop"],
};

const comparison = {
  status: "Fail",
  diffPages: ["/works/"],
  details: {
    "/": { mobile: { hasProblem: false }, laptop: { hasProblem: false } },
    "/works/": {
      mobile: { hasProblem: false },
      laptop: { hasProblem: true, reason: "size", diffPercent: 3.2, hasDiffImage: true },
    },
  },
};

const updatedModules = [{ path: "github.com/hugolify/hugolify-theme", before: "v1.29.0", after: "v1.30.0" }];

describe("generateFullReport", () => {
  const report = generateFullReport({ site, date: "2026-12-12", comparison, updatedModules, version: "v1", prUrl: "https://github.com/o/r/pull/1" });

  it("only shows the devices of the site (no broken tablet images)", () => {
    assert.match(report, /### Laptop/);
    assert.doesNotMatch(report, /tablet/i);
  });

  it("lists modules with their version before and after", () => {
    assert.match(report, /\| `github.com\/hugolify\/hugolify-theme` \| v1\.29\.0 \| v1\.30\.0 \|/);
  });

  it("explains the problem and links the diff of the failing device", () => {
    assert.match(report, /- Laptop: 3\.2% different \(page size changed\)/);
    assert.match(report, /compare\/works_laptop\.png/);
    assert.doesNotMatch(report, /compare\/works_mobile\.png/);
  });

  it("shows the Hugolify version and the date in the site locale", () => {
    assert.match(report, /Hugolify: \*\*v1\*\*/);
    assert.match(report, /samedi 12 décembre 2026/);
  });

  it("leaves screenshots out of pull requests", () => {
    const body = generateFullReport({ site, date: "2026-12-12", comparison, updatedModules, includeScreenshots: false });
    assert.doesNotMatch(body, /!\[/);
    assert.match(body, /Problematic pages/);
  });
});
