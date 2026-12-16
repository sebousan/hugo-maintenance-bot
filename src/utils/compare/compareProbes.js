// utils/compare/compareProbes.js
import { CHECKS } from "../../checks/index.js";

/**
 * Compares the probes (see probePages) of every page and device, check by check
 * @param {Object} before - probe.json before the update
 * @param {Object} after - probe.json after the update
 * @param {Object} [options]
 * @param {ReadonlyArray<Object>} [options.checks]
 * @param {boolean} [options.live] - "before" is the live site: checks with liveComparable: false are skipped
 * @returns {{ problems: Array<Object>, pages: string[] }} problems: { page, device, check, label, key, detail, screenshots? }
 */
export function compareProbes(before = {}, after = {}, { checks = CHECKS, live = false } = {}) {
  const problems = [];

  for (const [pagePath, devices] of Object.entries(before)) {
    const firstDevice = Object.keys(devices)[0];
    for (const [device, previous] of Object.entries(devices)) {
      const next = after[pagePath]?.[device];
      if (!next || previous.error) continue; // not probed: the screenshots already flag a missing page

      for (const check of checks) {
        if (live && check.liveComparable === false) continue;
        if (check.onePerPage && device !== firstDevice) continue;
        if (previous[check.id] == null || next[check.id] === null) continue; // the check itself failed
        for (const problem of check.compare(previous[check.id], next[check.id])) {
          problems.push({ page: pagePath, device, check: check.id, label: check.label, ...problem });
        }
      }
    }
  }

  return { problems, pages: [...new Set(problems.map((problem) => problem.page))] };
}
