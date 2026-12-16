// utils/modules/gomod.js

/**
 * Parses the `require` directives of a go.mod file
 * @param {string} content - go.mod content
 * @returns {Map<string, string>} Module path → version
 */
export function parseGoModRequires(content = "") {
  const modules = new Map();
  let inRequireBlock = false;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.replace(/\/\/.*$/, "").trim();
    if (!line) continue;

    let spec = null;
    if (inRequireBlock) {
      if (line === ")") inRequireBlock = false;
      else spec = line;
    } else if (/^require\s*\($/.test(line)) {
      inRequireBlock = true;
    } else if (/^require\s+/.test(line)) {
      spec = line.replace(/^require\s+/, "");
    }

    const match = spec?.match(/^(\S+)\s+(\S+)$/);
    if (match) modules.set(match[1], match[2]);
  }

  return modules;
}

/**
 * Lists the modules added, removed or bumped between two go.mod files
 * @param {string} beforeContent
 * @param {string} afterContent
 * @returns {Array<{ path: string, before: string|null, after: string|null }>}
 */
export function diffGoMod(beforeContent, afterContent) {
  const before = parseGoModRequires(beforeContent);
  const after = parseGoModRequires(afterContent);
  const paths = [...new Set([...before.keys(), ...after.keys()])].sort();

  return paths
    .filter((modulePath) => before.get(modulePath) !== after.get(modulePath))
    .map((modulePath) => ({
      path: modulePath,
      before: before.get(modulePath) ?? null,
      after: after.get(modulePath) ?? null,
    }));
}

/**
 * Detects the major version of the Hugolify theme a site is built on:
 * github.com/hugolify/hugolify-theme → "v1", github.com/hugolify/hugolify-theme/v2 → "v2"
 * @param {string} goModContent
 * @returns {string|null} "v1", "v2"… or null when the site does not use Hugolify
 */
export function detectHugolifyVersion(goModContent = "") {
  for (const modulePath of parseGoModRequires(goModContent).keys()) {
    const match = modulePath.match(/^github\.com\/hugolify\/hugolify-theme(?:\/(v\d+))?$/i);
    if (match) return match[1]?.toLowerCase() ?? "v1";
  }
  return null;
}

/** CSS framework of a Hugolify site, from its modules: design system first, Bootstrap otherwise */
const CSS_FRAMEWORKS = [
  ["DS", /^github\.com\/hugolify\/hugolify-theme-design-system(\/v\d+)?$/i],
  ["BS", /^github\.com\/(hugolify\/hugolify-theme-bootstrap(\/v\d+)?|twbs\/bootstrap|gohugoio\/hugo-mod-bootstrap-scss(\/v\d+)?)$/i],
];

/**
 * Hugolify stack of a site: versions of the theme and of the admin, CSS framework
 * @param {string} goModContent
 * @returns {{ theme: string|null, admin: string|null, css: "DS"|"BS"|null }}
 */
export function detectHugolifyStack(goModContent = "") {
  const modules = parseGoModRequires(goModContent);
  const versionOf = (name) => {
    const pattern = new RegExp(`^github\\.com/hugolify/${name}(/v\\d+)?$`, "i");
    for (const [modulePath, version] of modules) if (pattern.test(modulePath)) return version;
    return null;
  };
  const paths = [...modules.keys()];
  const css = CSS_FRAMEWORKS.find(([, pattern]) => paths.some((p) => pattern.test(p)))?.[0] ?? null;

  return { theme: versionOf("hugolify-theme"), admin: versionOf("hugolify-admin"), css };
}
