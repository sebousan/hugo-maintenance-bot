# Hugo Maintenance Bot

![Hugo Maintenance Bot](https://github.com/user-attachments/assets/869bcfde-5005-4347-82cd-ace81bf2700b)

[![npm version](https://badge.fury.io/js/@sebousan%2Fhugo-maintenance-bot.svg)](https://www.npmjs.com/package/@sebousan/hugo-maintenance-bot)

An automated maintenance bot for Hugo websites.

It handles:

- Updating Hugo modules (and listing each module with its version before and after)
- Updating Node packages within the ranges of `package.json` (listed the same way)
- Taking screenshots (before/after)
- Comparing screenshots (a page whose height changed or that could not be captured is flagged)
- Creating Pull Requests with visual diffs
- Merging automatically if there are no visual differences
- Creating content markdown pages (for your maintenance report website) — every run leaves a report, even without update or on error
- Sending notifications (Discord, Slack, email...)

Requires Node.js 22 or later, Hugo, Go and git.

## Installation

```bash
npm install @sebousan/hugo-maintenance-bot
# or
yarn add @sebousan/hugo-maintenance-bot
```

## Usage

```bash
# Process all sites in the datas directory
npx hugo-maintenance

# Process all sites in a specific folder : datas/folder
npx hugo-maintenance folder

# Process a specific site : datas/folder/website.yaml (with autoUpdate: false, locally only)
npx hugo-maintenance website

# Update, build, take screenshots and write the report only:
# no push, pull request, merge, commit or notification
npx hugo-maintenance folder --dry-run

# Build with the hugo of the PATH instead of each site's pinned version
npx hugo-maintenance website --system-hugo

# Follow up the pull requests left open by failed updates (no module update)
npx hugo-maintenance --pull-requests
```

The command exits with code 1 when a site failed (invalid config, build error…), so that CI shows it.

### Hugo and Dart Sass versions

Each site is updated and built with the Hugo version it is deployed with: `HUGO_VERSION` of its
`netlify.toml`. That version is downloaded once from the Hugo GitHub releases (extended edition when
available), checked against the SHA-256 published with the release, and cached in
`~/.cache/hugo-maintenance-bot/hugo/<version>/` (see `BOT_CACHE_DIR`). Linux (amd64, arm64) and macOS are
supported. Without a pinned version, or if the download fails, the bot uses the `hugo` of the PATH and
warns when its version differs from the site's.

Hugo compiles Sass with the `sass` executable of the PATH (Dart Sass), which recent Hugo versions require.
The builds get the Dart Sass version the site is deployed with: `DART_SASS_VERSION` of its `netlify.toml`,
downloaded once from the Dart Sass GitHub releases, checked against the SHA-256 GitHub records for the
archive, and cached in `~/.cache/hugo-maintenance-bot/dart-sass/<version>/`. Without a pinned version, or
if the download fails, the builds use the `sass` of the PATH, if any. `--system-hugo` does not change it.

### Node packages

When the site has a `package.json`, the bot also updates its Node packages, as `yarn upgrade` after
`hugo mod get -u` would by hand:

1. It installs the locked versions: `yarn install`, `npm install` or `pnpm install` (see `packageManager`).
2. It updates them within the ranges of the `package.json`: `yarn upgrade`, `npm update` or `pnpm update`.
   A `^1.2.0` range never gets 2.0.0. The lock file changes (with pnpm, the lower bounds of the ranges too).

An update of the packages alone opens a pull request, like an update of the modules. The "before" build
uses the packages of the branch (its `node_modules` is kept aside), so the comparison shows what the
packages changed too. The report lists each direct dependency whose version changed, before and after;
indirect dependencies are only mentioned (lock file). When the install or the update fails, the packages
are left as they were, the modules are updated anyway, and the report says why.

## Configuration

The bot expects a `datas/` directory in the current working directory containing site configurations in YAML format.

Example site config (`datas/folder/website.yaml`):

```yaml
title: My Site
name: mysite             # letters, digits, "-" and "_" only
locale: fr-FR            # dates of the report (default: en-US)
version: v2              # optional: Hugolify major version, checked against go.mod
autoUpdate: true         # optional: false = never processed in CI; locally, only when targeted by name
packageManager: yarn     # optional: npm, pnpm or yarn (guessed from the lock file)
repository:
  branch: main
  provider: github       # only GitHub is supported
  repo: username/repo
website:
  url: https://www.mysite.com
  pages:
    - /
    - /contact/
screenshots:             # default: all of them
  - mobile
  - tablet
  - laptop
netlify:                 # optional: only when the Netlify project is not found from website.url
  siteId: 3f6c1b2a-…
```

Configs are validated before anything runs: values end up in paths, git arguments and URLs.
An invalid config is reported and skipped; the other sites are still processed.

## Interactions

Screenshots are taken with closed menus and disabled clicks: they cannot see a menu that no longer opens.
So, before and after the update, on every page and device of the site config, the bot also runs
**checks** in a browser. Each check lives in its own file of `src/checks/`, listed in `src/checks/index.js`:

| Check | File | Regression (fails the update) | Audit (alert only) |
| --- | --- | --- | --- |
| Menus | `menus.js` | A menu (`aria-expanded` in the header or the navigation) that opened before no longer opens. Its screenshot, opened, is in the report | — |
| JavaScript errors | `jsErrors.js` | An error that appears with the update. Not compared when "before" is the live site | — |
| Files | `assets.js` | A file of the site (CSS, JavaScript, font…) that fails after the update (HTTP ≥ 400 or no answer). Fingerprints are ignored: `main.4f2a.css` and `main.9b03.css` are the same file | — |
| Forms | `forms/` | A form that disappears, or whose `action`, `method`, Netlify attribute or fields change. Never filled, never sent | Each form against its provider (see below) |

A regression fails the update, like a visual difference: the pull request is left open.
An audit only raises an alert, in the report and the notification: what it finds does not come from the
update, so it does not block it.

**Form providers**: each form is then checked against the service it posts to, without sending anything.
Providers live in `src/checks/forms/providers/`, listed in `providers/index.js` (first match wins):

| Provider | File | Recognized by | Checks (alerts) |
| --- | --- | --- | --- |
| Netlify Forms | `netlify.js` | `data-netlify` or `netlify` attribute | A `name`. In production, the live page must no longer carry the attribute: Netlify removes it from the forms it registers, so a form that keeps it was not processed (form detection disabled in the Netlify UI?). A plain GET of the page. With a [Netlify token](#secrets): the form is registered in Netlify, with the same fields |
| Brevo | `brevo.js` | `action` on `sibforms.com` | `EMAIL` field (upper case), hidden `locale` field, empty `email_address_check` honeypot. The endpoint answers (`HEAD`) |
| Mailchimp | `mailchimp.js` | `action` on `list-manage.com` | `u` (account) and `id` (audience) parameters, `EMAIL` field, `b_…` honeypot of the embedded code. The endpoint answers (`HEAD`). With a [Mailchimp key](#secrets): the audience of `id` exists |
| Other | — | No provider matches | An external endpoint must answer (`HEAD`: HTTP < 400, or 405 for a POST-only endpoint). An endpoint of the site (`/.netlify/functions/…`) is not called: it would run the function |

### Add or remove a form provider

- **Remove**: take it out of `PROVIDERS` in `src/checks/forms/providers/index.js` (and delete its file and its test).
  Its forms are then checked as "other".
- **Add**: create `src/checks/forms/providers/<name>.js`, add it to `PROVIDERS`, and its test in
  `test/checks/forms/providers/<name>.test.js`. Full contract in `providers/index.js`:

```js
// src/checks/forms/providers/formspree.js — example
import { actionUrl, hasField } from "./helpers.js";

/** @type {import("./index.js").FormProvider} */
export const formspree = {
  id: "formspree",
  name: "Formspree",
  checkEndpoint: true, // HEAD request to the action
  match: (form, { pageUrl }) => actionUrl(form, pageUrl)?.hostname === "formspree.io",
  requirements: (form) => (hasField(form, "email") ? [] : ["no email field"]),
  // audit: async (forms, site, options) => [{ form, ok, text }], // optional: checks of its own
};
```

Add the pages with forms (contact, newsletter) to `website.pages` to have them tested.

### Add or remove a check

- **Remove**: take it out of `CHECKS` in `src/checks/index.js` (and delete its file and its test in `test/checks/`).
- **Add**: create `src/checks/<name>.js`, add it to `CHECKS`, and its test in `test/checks/<name>.test.js`.
  Probing, comparison, report and notifications go through `CHECKS`: nothing else to change.

A check is an object (full contract in `src/checks/index.js`):

```js
// src/checks/headings.js — example: the main heading must not disappear
/** @type {import("./index.js").Check} */
export const headings = {
  id: "headings", // key of its data in probe.json
  label: "main heading", // name in the report
  onePerPage: true, // same on every device: compared once per page
  // setup(page, ctx) { … }, // optional: before the page loads (listeners)
  probe: (page) => page.$$eval("h1", (nodes) => nodes.map((node) => node.textContent.trim())),
  compare: (before = [], after = []) =>
    before.filter((text) => !after.includes(text)).map((text) => ({ key: text, detail: "missing after the update" })),
  // audit(probe, site) { … }, reportAudit(audit) { … }, alerts(audit) { … } // optional: alerts only
};
```

## Secrets

Every secret below is optional: without it, its step is skipped (and logged). The API calls only read
(GET): nothing is sent, created or changed.

| Secret | Used for | Where to find it |
| --- | --- | --- |
| `GH_TOKEN` | Clone the sites, open and merge the pull requests, push the reports | GitHub: Settings › Developer settings › Personal access tokens |
| `DISCORD_WEBHOOK_URL` | Notifications | Discord: channel settings › Integrations › Webhooks |
| `NETLIFY_AUTH_TOKEN` | Netlify Forms registered, for the sites of **your** Netlify account | Netlify: User settings › Applications › Personal access tokens › New access token ([link](https://app.netlify.com/user/applications#personal-access-tokens)) |
| `NETLIFY_AUTH_TOKEN_<SITE>` | The same, for a site on the **client's** Netlify account (e.g. `NETLIFY_AUTH_TOKEN_ACME`) | The same page, from an account of the client's Netlify team |
| `MAILCHIMP_API_KEY` / `MAILCHIMP_API_KEY_<SITE>` | Audience of the Mailchimp forms | Mailchimp: profile icon › Profile › Extras › API keys › Create A Key. The key ends with its data center (`…-us21`): keep it. New keys expire after one year |

`<SITE>` is the `name` of the site config in upper case, other characters as `_`: `acme` → `ACME`,
`my-site` → `MY_SITE`. The secret of the site wins over the shared one.

**Where to put them**

- **GitHub Actions**: in the repository that runs the bot (`sebousan/maintenance.uncinq.dev`), Settings ›
  Secrets and variables › Actions › New repository secret. Then hand each one to the bot in the workflow
  (`.github/workflows/maintenance.yml`, step "Run maintenance"). A secret not created yet is empty: its step
  is skipped.

  ```yaml
        - name: Run maintenance
          env:
            # …
            NETLIFY_AUTH_TOKEN: ${{ secrets.NETLIFY_AUTH_TOKEN }}
            NETLIFY_AUTH_TOKEN_ACME: ${{ secrets.NETLIFY_AUTH_TOKEN_ACME }}
            MAILCHIMP_API_KEY: ${{ secrets.MAILCHIMP_API_KEY }}
  ```

- **Locally**: in the `.env` of the working directory (never committed), read by the CLI.
- **Never in the YAML of a site**: it only holds `netlify.siteId` when needed (below), not a secret.

**Netlify project**: the bot finds it among the projects of the token, from the domain of `website.url`.
When the domain differs (site not live yet…), set its ID in the site config:

```yaml
netlify:
  siteId: 3f6c1b2a-… # Netlify: project configuration › project details
```

**Safety**: variables named like a secret (`TOKEN`, `API_KEY`, `SECRET`…) are removed from the
environment of the builds and npm install scripts (third-party code), and masked in the logs.
A Netlify personal access token acts as the user who created it, on all their teams: give it an expiry date.

## Project structure

```txt
bin/cli.js                 command line
src/
├── index.js               selects the sites, runs them one by one
├── processSite.js         the run of one site, step by step
├── config.js              shared constants
├── steps/                 one step per file (update, screenshots, probe, compare, pull request…)
├── checks/                interaction checks, listed in checks/index.js
└── utils/
    ├── build/             build before the update
    ├── compare/           screenshots and probes comparison
    ├── config/            site configs: loading, validation
    ├── git/               git, GitHub, push
    ├── modules/           go.mod, release notes
    ├── notifiers/         Discord, Slack, HTTP
    ├── packages/          Node packages: package manager, install and update, versions
    ├── report/            Markdown report, job summary, report front matter
    ├── toolchain/         Hugo, Dart Sass, versions of netlify.toml
    └── *.js               exec, file, logger, paths, static server, CI
test/                      mirrors src/ (test/checks/ for the checks)
```

## Reports

For each site and run, the bot writes `content/websites/<name>/<YYYY-MM-DD>.md` with a `status`:

| Status | Meaning |
| --- | --- |
| `OK` | Modules or packages updated, no visual difference: the pull request was merged |
| `Fail` | Modules or packages updated, visual differences: the pull request is left open |
| `Unchanged` | No module or package to update |
| `Pending` | Not updated: the pull request of a previous update is still open (merge or close it) |
| `Error` | The run failed (clone, build…): the error is in the report |

The "before" screenshots come from the branch built before the update, the same way as after it:
the comparison shows what the modules and packages changed, not the differences between production and a local
build (redirects, CDN, analytics…). When the branch does not build, the live site stands in.
A page captured neither before nor after is not a difference but listed as "not checked"
(probably missing: check `website.pages`).

The report links the changes of each module (GitHub compare) and quotes the breaking changes announced
by the release notes between both versions, plus any new major version; they are also notified.

Other front matter fields, when known: `version` (Hugolify major version, from `go.mod`),
`theme` and `admin` (versions of `hugolify-theme` and `hugolify-admin` on the branch: after the update
only when the pull request was merged), `css` (`DS` for `hugolify-theme-design-system`, `BS` for Bootstrap),
`hugo` and `go` (versions pinned in the site's `netlify.toml`), `modules` (number of updated modules),
`packages` (number of updated direct dependencies, when the site has a `package.json`),
`breaking` (number of modules announcing a breaking change) and `pullRequest` (URL). The bot warns when the site is deployed with another Hugo minor version
than the one it builds with.

Screenshots go to `static/images/screenshots/<name>/<YYYY-MM-DD>/{before,after,compare}/`.
In GitHub Actions, a recap table is also added to the job summary.

### Pull requests of failed updates

A `Fail` report leaves its pull request open for review. `--pull-requests` checks these pull requests
on GitHub: one merged or closed since is recorded in its report (`resolution: merged` or `closed`,
`resolvedAt`), the reports are pushed in one commit, and each resolution is notified
(merged in green, closed in red). Run it on a frequent schedule to be told as soon as a fix is merged
(see [examples/pull-requests.yml](examples/pull-requests.yml)).

## Environment Variables

| Variable | Required | Description |
| --- | --- | --- |
| `GH_TOKEN` | ✅ | GitHub Personal Access Token (clone, branch, PR, merge) |
| `GIT_USER_EMAIL` | ✅ | Git user email for commits |
| `GIT_USER_NAME` | ✅ | Git user name for commits |
| `BOT_CACHE_DIR` | | Cache folder (Hugo and Dart Sass); default `$XDG_CACHE_HOME/hugo-maintenance-bot` or `~/.cache/hugo-maintenance-bot` |
| `NETLIFY_AUTH_TOKEN[_<SITE>]`, `MAILCHIMP_API_KEY[_<SITE>]` | | Optional API checks of the forms, see [Secrets](#secrets) |

For local runs, put them in a `.env` file: it is read by the CLI and never overrides the real environment.

## Security

- Commands run without a shell: config values cannot inject commands.
- The token is given to git through an HTTP header in the environment (like `actions/checkout`):
  it never appears in command lines, remote URLs, `.git/config` or the logs.
- Secrets are removed from the environment of third-party code: `npm install` scripts, PostCSS…
- Git hooks of the cloned sites are not run; the global git config is never modified.
- Only tracked files are committed in the sites; only the site's report paths in the maintenance repository.
- Logs mask the token, the webhook URLs and every variable named like a secret (`TOKEN`, `API_KEY`…).
- Hugo binaries come from the official GitHub releases, are checked against their published SHA-256
  and must report the expected version before being cached.
- Dart Sass comes from its official GitHub releases, is checked against the SHA-256 GitHub records for
  the archive (the token, when set, only goes to the GitHub API, never to the download) and must report
  the expected version before being cached.

## Notifications

Notifications are sent at the end of each site processing. A channel is automatically activated when its environment variable is set — no configuration needed.

| Channel | Environment variable | Status |
| --- | --- | --- |
| Discord | `DISCORD_WEBHOOK_URL` | ✅ Available |
| Slack | `SLACK_WEBHOOK_URL` | ✅ Available |
| Email | `SMTP_HOST` | Coming soon |

To get a Discord webhook URL: go to your Discord server settings → Integrations → Webhooks → New Webhook.

## GitHub Actions

You can automate the maintenance using GitHub Actions. An example workflow is provided in [examples/github-action.yml](examples/github-action.yml).

This workflow:

1. Runs on a schedule (e.g., every 2 months) or by hand, for a folder or a site
2. Sets up Node.js and Hugo
3. Installs the locked dependencies (without install scripts) and the Playwright browser
4. Runs the maintenance script for your websites

[examples/pull-requests.yml](examples/pull-requests.yml) follows up the pull requests of failed updates
every hour of the working day: a light job (no Hugo, no browser).

## Development

```bash
npm install
npm test   # node:test, no extra dependency
```
