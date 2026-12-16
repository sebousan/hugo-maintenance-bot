// utils/report/subject.js — what an update changed, in words (commit, pull request)

/**
 * @param {Array} [updatedModules]
 * @param {{ changed?: boolean }} [packages] - See updatePackages
 * @returns {string} "Hugo modules", "packages" or "Hugo modules and packages"
 */
export function updateSubject(updatedModules = [], packages = {}) {
  const parts = [updatedModules.length > 0 && "Hugo modules", packages.changed && "packages"].filter(Boolean);
  return parts.join(" and ") || "Hugo modules";
}
