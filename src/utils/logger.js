// utils/logger.js
import { styleText } from "node:util";
import { SECRET_ENV_PATTERN } from "./secrets.js";

/** Environment variables whose values must never reach the logs */
const SECRET_ENV_VARS = ["GH_TOKEN", "GITHUB_TOKEN", "DISCORD_WEBHOOK_URL", "SLACK_WEBHOOK_URL"];

const IS_GITHUB_ACTIONS = process.env.GITHUB_ACTIONS === "true";

/**
 * Masks secret values. Defence in depth: errors of child processes or HTTP
 * clients may echo a token or a webhook URL.
 * @param {unknown} message
 * @returns {string}
 */
export function redact(message) {
  let text = String(message);
  // The listed variables, and every variable named like a secret (NETLIFY_AUTH_TOKEN_<SITE>, MAILCHIMP_API_KEY…)
  for (const [name, value] of Object.entries(process.env)) {
    if (!SECRET_ENV_VARS.includes(name) && !SECRET_ENV_PATTERN.test(name)) continue;
    if (value && value.length >= 8) text = text.replaceAll(value, "***");
  }
  return text;
}

/**
 * Returns current timestamp in ISO format without milliseconds
 * @returns {string}
 */
const timestamp = () => new Date().toISOString().replace("T", " ").slice(0, 19);

function print(stream, color, icon, message) {
  const line = `[${timestamp()}] ${icon} ${redact(message)}`;
  stream.write(`${styleText(color, line, { stream })}\n`);
}

export const logger = {
  info: (msg) => print(process.stdout, "cyan", "ℹ️ ", msg),
  success: (msg) => print(process.stdout, "green", "✅", msg),
  warn: (msg) => print(process.stderr, "yellow", "⚠️ ", msg),
  error: (msg) => print(process.stderr, "red", "❌", msg),

  /** Opens a collapsible section in GitHub Actions logs (a plain title elsewhere) */
  group(title) {
    if (IS_GITHUB_ACTIONS) process.stdout.write(`::group::${redact(title)}\n`);
    else print(process.stdout, "bold", "▶", title);
  },

  groupEnd() {
    if (IS_GITHUB_ACTIONS) process.stdout.write("::endgroup::\n");
  },
};
