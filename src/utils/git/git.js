// utils/git/git.js
import { run } from "../exec.js";

/**
 * Environment giving git access to GitHub with GH_TOKEN, without putting the
 * token on the command line, in the remote URL or in .git/config
 * (same technique as actions/checkout).
 * @param {string} [token]
 * @returns {Record<string, string>}
 */
export function gitAuthEnv(token = process.env.GH_TOKEN) {
  const env = { GIT_TERMINAL_PROMPT: "0" };
  if (!token) return env;

  const credentials = Buffer.from(`x-access-token:${token}`).toString("base64");
  return {
    ...env,
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "http.https://github.com/.extraheader",
    GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${credentials}`,
  };
}

/**
 * Commit identity from GIT_USER_NAME / GIT_USER_EMAIL, scoped to the command
 * (the machine's global git config is left untouched).
 * @returns {Record<string, string>}
 */
export function gitIdentityEnv() {
  const env = {};
  const { GIT_USER_NAME: name, GIT_USER_EMAIL: email } = process.env;
  if (name) Object.assign(env, { GIT_AUTHOR_NAME: name, GIT_COMMITTER_NAME: name });
  if (email) Object.assign(env, { GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_EMAIL: email });
  return env;
}

/**
 * Clone URL: HTTPS when a token is available (CI), SSH otherwise (local runs)
 * @param {string} repo - "owner/repo"
 * @param {string} [token]
 * @returns {string}
 */
export function cloneUrl(repo, token = process.env.GH_TOKEN) {
  return token ? `https://github.com/${repo}.git` : `git@github.com:${repo}.git`;
}

/**
 * Current branch of a repository ("main" on a detached HEAD)
 * @param {string} [cwd]
 * @returns {Promise<string>}
 */
export async function currentBranch(cwd) {
  const branch = await run("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd });
  return branch && branch !== "HEAD" ? branch : "main";
}
