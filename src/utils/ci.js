// utils/ci.js

/**
 * Whether the bot runs in CI: GitHub Actions and most CI services set CI=true
 * @param {Record<string, string|undefined>} [env]
 * @returns {boolean}
 */
export function isCI(env = process.env) {
  return /^(1|true)$/i.test(env.CI ?? "") || env.GITHUB_ACTIONS === "true";
}
