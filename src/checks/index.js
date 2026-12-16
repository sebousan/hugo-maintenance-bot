// checks/index.js — interaction checks run before and after each update (see steps/probePages.js).
//
// To add a check: create a file in this folder that exports an object following the `Check`
// contract below, then add it to CHECKS. To remove one: take it out of CHECKS (and delete its file).
// Nothing else needs to change: probing, comparison, report and notifications go through this list.
import { assets } from "./assets.js";
import { forms } from "./forms/index.js";
import { jsErrors } from "./jsErrors.js";
import { menus } from "./menus.js";

/**
 * @typedef {Object} ProbeContext
 * @property {string} type - "before" or "after"
 * @property {string} pagePath
 * @property {string} device
 * @property {string} url - URL of the loaded page
 * @property {string} origin - Origin of the tested build
 * @property {string} outDir - Folder of the screenshots of this run and type
 * @property {() => Promise<void>} reload - Loads the page again (after a click that navigated away)
 */

/**
 * @typedef {Object} Problem
 * @property {string} key - What is broken ("main-menu", "contact"…), "" when the label says it all
 * @property {string} detail - Why
 * @property {{ before: string|null, after: string|null }} [screenshots] - Files to show in the report
 */

/**
 * @typedef {Object} Check
 * @property {string} id - Key of its data in probe.json
 * @property {string} label - Name of what it checks, in the report ("menu", "form"…)
 * @property {boolean} [onePerPage] - Same result on every device: compared on the first device only
 * @property {boolean} [liveComparable] - false: not compared when "before" is the live site
 * @property {(page: import("playwright").Page, ctx: ProbeContext) => any} [setup] - Before the page loads (listeners); its return value is passed to probe
 * @property {(page: import("playwright").Page, ctx: ProbeContext, state: any) => Promise<any>} probe - After the page loaded: the data saved in probe.json
 * @property {(before: any, after: any) => Problem[]} compare - Regressions between both probes
 * @property {(probe: Object, site: Object) => Promise<any>} [audit] - On the "after" probe, what does not depend on the update (never fails it)
 * @property {(audit: any) => string[]} [reportAudit] - Markdown lines of the audit for the report
 * @property {(audit: any) => string[]} [alerts] - Alerts of the audit, for notifications
 */

/** @type {ReadonlyArray<Check>} Run in this order: forms are read before menus are clicked */
export const CHECKS = Object.freeze([jsErrors, assets, forms, menus]);
