import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  breakingLines,
  collectModuleChanges,
  compareVersions,
  githubModule,
  versionRef,
} from "../src/utils/modules/releaseNotes.js";

/** GitHub client listing releases per "owner/repo", counting the calls */
function fakeOctokit(releases) {
  const calls = [];
  return {
    calls,
    rest: {
      repos: {
        listReleases: async ({ owner, repo }) => {
          calls.push(`${owner}/${repo}`);
          const data = releases[`${owner}/${repo}`];
          if (data instanceof Error) throw data;
          return { data: data ?? [] };
        },
      },
    },
  };
}

const release = (tag, body) => ({ tag_name: tag, html_url: `https://github.com/r/${tag}`, body, draft: false });

describe("releaseNotes helpers", () => {
  it("finds the GitHub repository of a module, not of a module in a subfolder", () => {
    assert.deepEqual(githubModule("github.com/hugolify/hugolify-theme/v2"), { owner: "hugolify", repo: "hugolify-theme" });
    assert.deepEqual(githubModule("github.com/twbs/icons"), { owner: "twbs", repo: "icons" });
    assert.equal(githubModule("github.com/gohugoio/hugo-mod-jslibs-dist/popperjs/v2"), null);
    assert.equal(githubModule("gitlab.com/o/r"), null);
  });

  it("gives the commit of a pseudo-version, the tag otherwise", () => {
    assert.deepEqual(versionRef("v0.0.0-20261211083300-8eae4331f261"), { ref: "8eae4331f261", tagged: false });
    assert.deepEqual(versionRef("v0.265.1-0.20261211185915-bc3f40176b3c"), { ref: "bc3f40176b3c", tagged: false });
    assert.deepEqual(versionRef("v3.3.1+incompatible"), { ref: "v3.3.1", tagged: true });
    assert.deepEqual(versionRef("v2.0.0-65"), { ref: "v2.0.0-65", tagged: true });
  });

  it("compares semantic versions, pre-releases included", () => {
    assert.ok(compareVersions("v1.37.0", "v1.36.0") > 0);
    assert.ok(compareVersions("v1.10.0", "v1.9.9") > 0);
    assert.ok(compareVersions("v2.0.0-65", "v2.0.0-63") > 0);
    assert.ok(compareVersions("v2.0.0-9", "v2.0.0-10") < 0);
    assert.ok(compareVersions("v2.0.0-rc.1", "v2.0.0") < 0);
    assert.equal(compareVersions("v3.3.1+incompatible", "3.3.1"), 0);
    assert.equal(compareVersions("latest", "v1.0.0"), null);
  });

  it("quotes the lines of a release that announce a breaking change", () => {
    const body = [
      "* feat: drop the Bootstrap Icons font for hugolify-theme-icons (118d7d9)",
      "",
      "Breaking for sites that relied on the font: import hugolify-theme-icons.",
      "* fix: keep the size of an icon",
      "* refactor(css)!: rename the spacing variables",
      "### ⚠ BREAKING CHANGES",
      "* admin: `fields.links` now takes a list",
      "### Bug Fixes",
      "* unrelated fix",
    ].join("\n");
    assert.deepEqual(breakingLines(body), [
      "Breaking for sites that relied on the font: import hugolify-theme-icons.",
      "refactor(css)!: rename the spacing variables",
      "admin: `fields.links` now takes a list",
    ]);
    assert.deepEqual(breakingLines("* feat: new block\n* fix: typo"), []);
    assert.deepEqual(breakingLines(undefined), []);
  });
});

describe("collectModuleChanges", () => {
  it("links the changes and quotes the breaking releases within the update only", async () => {
    const octokit = fakeOctokit({
      "hugolify/hugolify-theme-bootstrap": [
        release("v1.41.1", "* fix: spacing"),
        release("v1.37.0", "Breaking for sites that relied on the font."),
        release("v1.36.0", "Breaking: already applied before the update"),
        release("v1.38.0", "### Breaking changes\n* `$icons-map` renamed"),
      ],
    });
    const [bootstrap, designSystem, added] = await collectModuleChanges(
      [
        { path: "github.com/hugolify/hugolify-theme-bootstrap", before: "v1.36.0", after: "v1.41.1" },
        { path: "github.com/hugolify/hugolify-theme-design-system", before: "v0.0.0-20261126112927-22a4a862f5fe", after: "v0.0.0-20261211083300-8eae4331f261" },
        { path: "github.com/hugolify/hugolify-theme-icons", before: null, after: "v1.9.0" },
      ],
      { octokit }
    );

    assert.equal(bootstrap.compareUrl, "https://github.com/hugolify/hugolify-theme-bootstrap/compare/v1.36.0...v1.41.1");
    assert.deepEqual(
      bootstrap.breaking.map((r) => [r.tag, r.lines]),
      [
        ["v1.37.0", ["Breaking for sites that relied on the font."]],
        ["v1.38.0", ["`$icons-map` renamed"]],
      ]
    );
    // Pseudo-versions: a link between both commits, no release to read
    assert.equal(designSystem.compareUrl, "https://github.com/hugolify/hugolify-theme-design-system/compare/22a4a862f5fe...8eae4331f261");
    assert.equal(designSystem.breaking, undefined);
    assert.equal(added.compareUrl, undefined);
    assert.deepEqual(octokit.calls, ["hugolify/hugolify-theme-bootstrap"]);
  });

  it("reads the releases of a repository once, and keeps the links when they cannot be read", async () => {
    const octokit = fakeOctokit({ "o/shared": [release("v1.1.0", "BREAKING: x")], "o/broken": new Error("rate limited") });
    const modules = [
      { path: "github.com/o/shared", before: "v1.0.0", after: "v1.1.0" },
      { path: "github.com/o/shared/v2", before: "v2.0.0", after: "v2.1.0" },
      { path: "github.com/o/broken", before: "v1.0.0", after: "v1.1.0" },
    ];
    const [first, second, broken] = await collectModuleChanges(modules, { octokit });
    assert.equal(first.breaking[0].tag, "v1.1.0");
    assert.equal(second.breaking, undefined);
    assert.equal(octokit.calls.filter((call) => call === "o/shared").length, 1);
    assert.equal(broken.compareUrl, "https://github.com/o/broken/compare/v1.0.0...v1.1.0");
    assert.equal(broken.breaking, undefined);

    const [withoutClient] = await collectModuleChanges([modules[0]]);
    assert.equal(withoutClient.compareUrl, first.compareUrl);
    assert.equal(withoutClient.breaking, undefined);
  });

  it("flags a new major version, even when its notes announce nothing", async () => {
    const octokit = fakeOctokit({ "hugolify/hugolify-admin": [release("v1.1.1", "* fix"), release("v1.0.0", "* feat: lists")] });
    const [admin] = await collectModuleChanges(
      [{ path: "github.com/hugolify/hugolify-admin", before: "v0.9.2", after: "v1.1.1" }],
      { octokit }
    );
    assert.deepEqual(admin.breaking, [
      {
        tag: "v1.1.1",
        url: "https://github.com/hugolify/hugolify-admin/releases/tag/v1.1.1",
        lines: ["New major version (v0.9.2 → v1.1.1): breaking changes are likely"],
      },
    ]);
  });
});
