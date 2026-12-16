// utils/notifiers/message.js
import { redact } from "../logger.js";

/** Discord rejects embed field values over 1024 characters */
const MAX_FIELD_LENGTH = 1000;

const STATUSES = {
  OK: { icon: "✅", label: "No visual difference" },
  Fail: { icon: "❌", label: "Differences detected: review needed" },
  Error: { icon: "💥", label: "Maintenance failed" },
  // Follow-up of the pull request of a failed update (see syncPullRequests)
  Fixed: { icon: "✅", label: "Visual differences reviewed: pull request merged" },
  Closed: { icon: "🚫", label: "Pull request closed without merging: updates not applied" },
};

/** Statuses notified in green */
const SUCCESSES = new Set(["OK", "Fixed"]);

const truncate = (text, max = MAX_FIELD_LENGTH) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/**
 * Builds a normalized notification payload from a site result.
 * Each notifier (Discord, Slack…) maps this common structure to its own format.
 *
 * @param {Object} params
 * @param {Object} params.site - Normalized site config
 * @param {string} params.status - "OK", "Fail" or "Error"; "Fixed" or "Closed" for the follow-up of a pull request
 * @param {string|null} [params.prUrl] - Pull request URL
 * @param {boolean} [params.merged] - Whether the pull request was merged
 * @param {string|null} [params.version] - Hugolify major version
 * @param {Array<string>} [params.diffPages] - Pages with visual differences
 * @param {Array<Object>} [params.interactionProblems] - Menus, JavaScript errors, forms broken by the update
 * @param {Array<{ text: string }>} [params.interactionAlerts] - Alerts of the checks' audits (e.g. a form endpoint down)
 * @param {Array<string>} [params.unavailablePages] - Pages captured neither before nor after
 * @param {Array<Object>} [params.updatedModules] - Updated Hugo modules (with `breaking`, see collectModuleChanges)
 * @param {Object|null} [params.packages] - Updated Node packages (see updatePackages)
 * @param {string} [params.error] - Error message when status is "Error"
 * @returns {{ title: string, isFail: boolean, fields: Array<{ name: string, value: string }> }}
 */
export function buildNotificationPayload({
  site,
  status,
  prUrl = null,
  merged = false,
  version = null,
  diffPages = [],
  interactionProblems = [],
  interactionAlerts = [],
  unavailablePages = [],
  updatedModules = [],
  packages = null,
  error,
}) {
  const { icon, label } = STATUSES[status] ?? STATUSES.Error;
  const fields = [];

  let statusText = label;
  if (status === "OK" && prUrl) statusText += merged ? " — pull request merged" : " — pull request NOT merged";
  fields.push({ name: "Status", value: statusText });

  if (version ?? site.version) fields.push({ name: "Hugolify", value: version ?? site.version });

  if (updatedModules.length > 0) {
    const modules = updatedModules.map((m) => `${m.path}: ${m.before ?? "∅"} → ${m.after ?? "∅"}`).join("\n");
    fields.push({ name: "Updated modules", value: truncate(modules) });
  }

  if (packages?.updated?.length > 0) {
    const list = packages.updated.map((p) => `${p.name}: ${p.before ?? "∅"} → ${p.after ?? "∅"}`).join("\n");
    fields.push({ name: "Updated packages", value: truncate(list) });
  } else if (packages?.changed) {
    fields.push({ name: "Updated packages", value: "Indirect dependencies only" });
  }
  if (packages?.error) fields.push({ name: "⚠️ Packages not updated", value: truncate(redact(packages.error)) });

  const breaking = updatedModules.filter((m) => m.breaking?.length);
  if (breaking.length > 0) {
    const releases = breaking.map((m) => `${m.path}: ${m.breaking.map((release) => release.tag).join(", ")}`);
    fields.push({ name: "⚠️ Breaking changes announced", value: truncate(releases.join("\n")) });
  }

  if (diffPages.length > 0) {
    fields.push({ name: "Pages with visual differences", value: truncate(diffPages.join("\n")) });
  }

  if (interactionProblems.length > 0) {
    const problems = interactionProblems.map((p) => `${p.page} (${p.device}): ${p.label}${p.key ? ` ${p.key}` : ""}`);
    fields.push({ name: "Broken interactions", value: truncate(problems.join("\n")) });
  }

  if (interactionAlerts.length > 0) {
    fields.push({ name: "⚠️ Alerts", value: truncate(interactionAlerts.map((alert) => alert.text).join("\n")) });
  }

  if (unavailablePages.length > 0) {
    fields.push({
      name: "⚠️ Pages not checked (captured neither before nor after)",
      value: truncate(unavailablePages.join("\n")),
    });
  }

  if (error) fields.push({ name: "Error", value: truncate(redact(error)) });
  if (prUrl) fields.push({ name: "Pull request", value: prUrl });
  if (site.website?.url) fields.push({ name: "Website", value: site.website.url });

  return {
    title: truncate(`${icon} ${site.title} — maintenance update`, 250),
    isFail: !SUCCESSES.has(status) || (Boolean(prUrl) && !merged),
    fields,
  };
}
