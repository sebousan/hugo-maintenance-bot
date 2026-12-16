import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { detectHugolifyStack, detectHugolifyVersion, diffGoMod, parseGoModRequires } from "../src/utils/modules/gomod.js";

const V1 = `module github.com/sebousan/site

go 1.21

require github.com/single/module v0.1.0 // indirect

require (
\tgithub.com/hugolify/hugolify-admin v0.9.1 // indirect
\tgithub.com/hugolify/hugolify-theme v1.26.21 // indirect
\tgithub.com/hugolify/hugolify-theme-5 v0.0.0-20260212091227-a5cb15a3b251 // indirect
\tgithub.com/midzer/tobii v3.0.0+incompatible // indirect
)
`;

const V1_UPDATED = V1.replace("v0.9.1", "v0.9.2")
  .replace("v1.26.21", "v1.27.14")
  .replace("\tgithub.com/midzer/tobii v3.0.0+incompatible // indirect\n", "\tgithub.com/new/module v1.0.0 // indirect\n");

const V2 = `module github.com/sebousan/site

require (
\tgithub.com/hugolify/hugolify-theme-6/v2 v2.1.0 // indirect
\tgithub.com/hugolify/hugolify-theme/v2 v2.88.0 // indirect
)
`;

describe("parseGoModRequires", () => {
  it("reads single-line and block requires, ignoring comments", () => {
    const modules = parseGoModRequires(V1);
    assert.equal(modules.size, 5);
    assert.equal(modules.get("github.com/single/module"), "v0.1.0");
    assert.equal(modules.get("github.com/midzer/tobii"), "v3.0.0+incompatible");
  });

  it("handles an empty file", () => {
    assert.equal(parseGoModRequires("").size, 0);
  });
});

describe("diffGoMod", () => {
  it("lists bumped, added and removed modules with their versions", () => {
    assert.deepEqual(diffGoMod(V1, V1_UPDATED), [
      { path: "github.com/hugolify/hugolify-admin", before: "v0.9.1", after: "v0.9.2" },
      { path: "github.com/hugolify/hugolify-theme", before: "v1.26.21", after: "v1.27.14" },
      { path: "github.com/midzer/tobii", before: "v3.0.0+incompatible", after: null },
      { path: "github.com/new/module", before: null, after: "v1.0.0" },
    ]);
  });

  it("is empty when only the formatting changed", () => {
    assert.deepEqual(diffGoMod(V1, V1.replaceAll("\t", "    ")), []);
  });
});

describe("detectHugolifyVersion", () => {
  it("detects v1 without being fooled by hugolify-theme-5", () => {
    assert.equal(detectHugolifyVersion(V1), "v1");
  });

  it("detects v2 without being fooled by hugolify-theme-6/v2", () => {
    assert.equal(detectHugolifyVersion(V2), "v2");
  });

  it("returns null when Hugolify is not used", () => {
    assert.equal(detectHugolifyVersion("module x\n\nrequire github.com/other/theme v1.0.0\n"), null);
  });
});

describe("detectHugolifyStack", () => {
  it("reads the theme and admin versions of a v2 site on the design system", () => {
    const goMod = `module x

require (
\tgithub.com/hugolify/hugolify-admin/v2 v2.0.0-65 // indirect
\tgithub.com/hugolify/hugolify-theme-design-system v0.0.0-20261126112927-22a4a862f5fe // indirect
\tgithub.com/hugolify/hugolify-theme-docs/v2 v2.7.0 // indirect
\tgithub.com/hugolify/hugolify-theme/v2 v2.88.0 // indirect
)
`;
    assert.deepEqual(detectHugolifyStack(goMod), { theme: "v2.88.0", admin: "v2.0.0-65", css: "DS" });
  });

  it("detects Bootstrap: built in v1, a module in v2", () => {
    const v1 = V1.replace(")", "\tgithub.com/twbs/bootstrap v5.3.8+incompatible // indirect\n)");
    assert.deepEqual(detectHugolifyStack(v1), { theme: "v1.26.21", admin: "v0.9.1", css: "BS" });
    const v2 = V2.replace(")", "\tgithub.com/hugolify/hugolify-theme-bootstrap/v2 v2.3.0 // indirect\n)");
    assert.equal(detectHugolifyStack(v2).css, "BS");
  });

  it("returns nulls for what is missing", () => {
    assert.deepEqual(detectHugolifyStack(V2), { theme: "v2.88.0", admin: null, css: null });
    assert.deepEqual(detectHugolifyStack(""), { theme: null, admin: null, css: null });
  });
});
