import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { menus } from "../../src/checks/menus.js";

const menu = (key, opened, extra = {}) => ({ key, opened, expanded: opened, screenshot: "home_mobile_menu-0.png", ...extra });

describe("checks/menus", () => {
  it("flags a menu that opened before and no longer opens", () => {
    const [problem] = menus.compare([menu("main-menu", true)], [menu("main-menu", false)]);
    assert.equal(problem.key, "main-menu");
    assert.match(problem.detail, /aria-expanded does not change/);
    assert.deepEqual(problem.screenshots, { before: "home_mobile_menu-0.png", after: "home_mobile_menu-0.png" });
  });

  it("flags a toggle that disappeared", () => {
    assert.match(menus.compare([menu("main-menu", true)], [])[0].detail, /missing/);
  });

  it("ignores a menu already broken before the update", () => {
    assert.deepEqual(menus.compare([menu("main-menu", false)], [menu("main-menu", false)]), []);
  });

  it("explains when aria-expanded changes but the content stays hidden", () => {
    const [problem] = menus.compare([menu("m", true)], [{ key: "m", opened: false, expanded: true }]);
    assert.match(problem.detail, /content stays hidden/);
  });
});
