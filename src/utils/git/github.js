// utils/git/github.js
import { Octokit } from "@octokit/rest";

let octokit;

/**
 * Returns an authenticated Octokit client (created once)
 * @returns {Octokit}
 */
export function getOctokit() {
  if (!octokit) {
    const token = process.env.GH_TOKEN;
    if (!token) throw new Error("Missing GH_TOKEN in environment");
    octokit = new Octokit({ auth: token, userAgent: "hugo-maintenance-bot" });
  }
  return octokit;
}

/**
 * Splits "owner/repo"
 * @param {string} fullName
 * @returns {{ owner: string, repo: string }}
 */
export function splitRepo(fullName) {
  const [owner, repo] = fullName.split("/");
  return { owner, repo };
}
