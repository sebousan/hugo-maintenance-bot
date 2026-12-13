#!/usr/bin/env node

import { parseArgs } from "node:util";
import { main } from "../src/index.js";
import { logger } from "../src/utils/logger.js";

const USAGE = `Usage: hugo-maintenance [group | site] [--dry-run] [--system-hugo]
       hugo-maintenance --pull-requests [--dry-run]

  (no argument)    every site of datas/*/
  <group>          every site of datas/<group>/
  <site>           the site whose "name" matches

Options:
  --dry-run        update, build, screenshots and report only:
                   no push, pull request, merge, commit or notification
  --system-hugo    build with the hugo of the PATH, instead of the version
                   pinned in each site's netlify.toml (downloaded and cached)
  --pull-requests  only follow up the pull requests of failed updates: one
                   merged or closed since is recorded in its report, pushed
                   and notified (no module update)
  -h, --help       show this help`;

let args;
try {
  args = parseArgs({
    allowPositionals: true,
    options: {
      "dry-run": { type: "boolean", default: false },
      "system-hugo": { type: "boolean", default: false },
      "pull-requests": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (args.values["pull-requests"] && args.positionals.length > 0) {
    throw new Error("--pull-requests follows up every site: it takes no group or site");
  }
} catch (err) {
  console.error(`${err.message}\n\n${USAGE}`);
  process.exit(2);
}

if (args.values.help) {
  console.log(USAGE);
  process.exit(0);
}

// Local runs: read secrets from .env (the real environment always wins)
try {
  process.loadEnvFile();
} catch (err) {
  if (err.code !== "ENOENT") logger.warn(`.env not loaded: ${err.message}`);
}

try {
  const results = await main({
    target: args.positionals[0] || null,
    dryRun: args.values["dry-run"],
    systemHugo: args.values["system-hugo"],
    pullRequests: args.values["pull-requests"],
  });
  if (results.some((result) => result.status === "Error" || result.reportError)) process.exitCode = 1;
} catch (err) {
  logger.error(`Fatal error: ${err.message}`);
  process.exitCode = 1;
}
