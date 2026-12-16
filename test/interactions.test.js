import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CHECKS } from "../src/checks/index.js";
import { compareProbes } from "../src/utils/compare/compareProbes.js";
import { generateInteractionsSection } from "../src/utils/report/markdownGenerator.js";
import { buildNotificationPayload } from "../src/utils/notifiers/message.js";

/** A check made for the tests: proves a new check plugs in without touching the engine */
const titles = {
  id: "titles",
  label: "title",
  probe: async () => [],
  compare: (before = [], after = []) => before.filter((t) => !after.includes(t)).map((t) => ({ key: t, detail: "missing" })),
};
const liveOnlyBuild = { ...titles, id: "build", label: "build-only", liveComparable: false };
const perPage = { ...titles, id: "perpage", label: "per page", onePerPage: true };

const probe = (values) => ({
  "/": { mobile: { titles: values, build: values, perpage: values }, laptop: { titles: values, build: values, perpage: values } },
});

describe("checks registry", () => {
  it("lists checks that follow the contract", () => {
    assert.ok(CHECKS.length > 0);
    for (const check of CHECKS) {
      assert.equal(typeof check.id, "string");
      assert.equal(typeof check.label, "string");
      assert.equal(typeof check.probe, "function");
      assert.equal(typeof check.compare, "function");
    }
    assert.equal(new Set(CHECKS.map((check) => check.id)).size, CHECKS.length, "ids must be unique");
  });
});

describe("compareProbes", () => {
  it("runs every given check on every page and device, and tags the problems", () => {
    const { problems, pages } = compareProbes(probe(["Home"]), probe([]), { checks: [titles] });
    assert.deepEqual(problems.map((p) => `${p.device} ${p.check} ${p.label} ${p.key}`), ["mobile titles title Home", "laptop titles title Home"]);
    assert.deepEqual(pages, ["/"]);
  });

  it("compares a onePerPage check on the first device only", () => {
    const { problems } = compareProbes(probe(["Home"]), probe([]), { checks: [perPage] });
    assert.deepEqual(problems.map((p) => p.device), ["mobile"]);
  });

  it("skips the checks not comparable with the live site", () => {
    assert.equal(compareProbes(probe(["Home"]), probe([]), { checks: [liveOnlyBuild], live: true }).problems.length, 0);
    assert.equal(compareProbes(probe(["Home"]), probe([]), { checks: [liveOnlyBuild] }).problems.length, 2);
  });

  it("skips a page that could not be probed before, and a check that failed", () => {
    const before = { "/": { mobile: { error: "timeout" } } };
    assert.deepEqual(compareProbes(before, probe([]), { checks: [titles] }).problems, []);
    const failed = { "/": { mobile: { titles: null } } };
    assert.deepEqual(compareProbes(probe(["Home"]), failed, { checks: [titles] }).problems, []);
  });
});

describe("interactions report and notification", () => {
  const site = { name: "jeantet", title: "Jeantet", website: { pages: ["/"] }, screenshots: ["mobile"] };
  const interactions = {
    checked: true,
    problems: [
      { page: "/", device: "mobile", check: "menus", label: "menu", key: "main-menu", detail: "does not open any more", screenshots: { before: "home_mobile_menu-0.png", after: "home_mobile_menu-0.png" } },
      { page: "/", device: "mobile", check: "errors", label: "new JavaScript error", key: "", detail: "TypeError: boom" },
    ],
    pages: ["/"],
    audits: {
      forms: {
        forms: [{ page: "/", key: "newsletter", provider: "Brevo" }],
        findings: [{ page: "/", form: "newsletter", provider: "Brevo", ok: false, text: "endpoint answers HTTP 404" }],
      },
    },
    alerts: [{ check: "forms", text: "Form endpoint https://abc.sibforms.com/serve/XYZ: HTTP 404" }],
    skipped: [],
  };

  it("lists the regressions, their screenshots and the audits", () => {
    const section = generateInteractionsSection({ site, date: "2026-12-15", comparison: { interactions } });
    assert.match(section, /❌ Regressions/);
    assert.match(section, /menu « main-menu » — does not open any more/);
    assert.match(section, /new JavaScript error — TypeError: boom/);
    assert.match(section, /\/images\/screenshots\/jeantet\/2026-12-15\/after\/home_mobile_menu-0\.png/);
    assert.match(section, /### Forms/);
    assert.match(section, /\| \/ \| newsletter \| Brevo \| ⚠️ endpoint answers HTTP 404 \|/);
  });

  it("says when nothing regressed, and what was skipped against the live site", () => {
    const comparison = { interactions: { ...interactions, problems: [], audits: {}, skipped: ["new JavaScript error"] } };
    const section = generateInteractionsSection({ site, date: "2026-12-15", comparison });
    assert.match(section, /✅ No regression/);
    assert.match(section, /Not compared with the live site.*new JavaScript error/);
  });

  it("notifies the broken interactions and the alerts", () => {
    const payload = buildNotificationPayload({ site, status: "Fail", interactionProblems: interactions.problems, interactionAlerts: interactions.alerts });
    const fields = Object.fromEntries(payload.fields.map((f) => [f.name, f.value]));
    assert.match(fields["Broken interactions"], /\/ \(mobile\): menu main-menu/);
    assert.match(fields["⚠️ Alerts"], /HTTP 404/);
  });
});
