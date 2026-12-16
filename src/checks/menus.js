// checks/menus.js — a menu that opened before the update must still open after
import path from "node:path";
import { pageSlug } from "../utils/paths.js";

/** Menu toggles: elements of the header or the navigation exposing their state with aria-expanded */
const TOGGLE_SELECTOR = 'header [aria-expanded], nav [aria-expanded], [role="banner"] [aria-expanded]';

/** Screenshot of an opened menu: <page>_<device>_menu-<n>.png */
export const menuFileName = (pagePath, device, index) => `${pageSlug(pagePath)}_${device}_menu-${index}.png`;

/** @type {import("./index.js").Check} */
export const menus = {
  id: "menus",
  label: "menu",

  /** Opens every visible toggle, checks it opens, screenshots it, then closes it */
  async probe(page, ctx) {
    const found = [];
    const toggles = await page.locator(TOGGLE_SELECTOR).all();

    for (const [index, toggle] of toggles.entries()) {
      if (!(await toggle.isVisible().catch(() => false))) continue;
      const controls = await toggle.getAttribute("aria-controls");
      const label = ((await toggle.getAttribute("aria-label")) || (await toggle.innerText().catch(() => ""))).trim().slice(0, 60);
      const menu = { key: controls || label || `#${index}`, controls, label };

      try {
        menu.before = await toggle.getAttribute("aria-expanded");
        await toggle.click({ timeout: 5_000 });
        await page.waitForTimeout(400);
        if (page.url() !== ctx.url) {
          menu.navigated = true; // a link, not a menu: back to the page
          await ctx.reload();
          found.push(menu);
          continue;
        }
        menu.expanded = (await toggle.getAttribute("aria-expanded")) === "true";
        if (controls) menu.targetVisible = await page.locator(`[id="${controls}"]`).isVisible().catch(() => false);
        menu.opened = menu.before !== "true" && menu.expanded && menu.targetVisible !== false;
        menu.screenshot = menuFileName(ctx.pagePath, ctx.device, found.length);
        await page.screenshot({ path: path.join(ctx.outDir, menu.screenshot) });

        // Close it, so the next toggle starts from a closed menu
        await page.keyboard.press("Escape");
        await page.waitForTimeout(200);
        menu.closedByEscape = (await toggle.getAttribute("aria-expanded")) !== "true";
        if (!menu.closedByEscape) {
          await toggle.click({ timeout: 5_000 }).catch(() => {});
          await page.waitForTimeout(200);
        }
      } catch (err) {
        menu.opened = false;
        menu.error = err.message.split("\n")[0];
      }
      found.push(menu);
    }
    return found;
  },

  compare(before = [], after = []) {
    const problems = [];
    const afterByKey = new Map(after.map((menu) => [menu.key, menu]));

    for (const menu of before) {
      if (!menu.opened) continue; // already broken, or not a menu: nothing to compare
      const next = afterByKey.get(menu.key);
      const screenshots = { before: menu.screenshot ?? null, after: next?.screenshot ?? null };
      if (!next) {
        problems.push({ key: menu.key, detail: "toggle missing after the update", screenshots });
      } else if (!next.opened) {
        const why = next.error ?? (next.expanded ? "its content stays hidden" : "aria-expanded does not change");
        problems.push({ key: menu.key, detail: `does not open any more (${why})`, screenshots });
      }
    }
    return problems;
  },
};
