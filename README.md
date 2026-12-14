# Hugo Maintenance Bot

![Hugo Maintenance Bot](https://github.com/user-attachments/assets/869bcfde-5005-4347-82cd-ace81bf2700b)

[![npm version](https://badge.fury.io/js/@sebousan%2Fhugo-maintenance-bot.svg)](https://www.npmjs.com/package/@sebousan/hugo-maintenance-bot)

An automated maintenance bot for Hugo websites.

It handles:

- Updating Hugo modules (and listing each module with its version before and after)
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
```

Configs are validated before anything runs: values end up in paths, git arguments and URLs.
An invalid config is reported and skipped; the other sites are still processed.

## Reports

For each site and run, the bot writes `content/websites/<name>/<YYYY-MM-DD>.md` with a `status`:

| Status | Meaning |
| --- | --- |
| `OK` | Modules updated, no visual difference: the pull request was merged |
| `Fail` | Modules updated, visual differences: the pull request is left open |
| `Unchanged` | No module to update |
| `Pending` | Not updated: the pull request of a previous update is still open (merge or close it) |
| `Error` | The run failed (clone, build…): the error is in the report |

The "before" screenshots come from the branch built before the update, the same way as after it:
the comparison shows what the modules changed, not the differences between production and a local
build (redirects, CDN, analytics…). When the branch does not build, the live site stands in.
A page captured neither before nor after is not a difference but listed as "not checked"
(probably missing: check `website.pages`).

The report links the changes of each module (GitHub compare) and quotes the breaking changes announced
by the release notes between both versions, plus any new major version; they are also notified.

Other front matter fields, when known: `version` (Hugolify major version, from `go.mod`),
`theme` and `admin` (versions of `hugolify-theme` and `hugolify-admin` on the branch: after the update
only when the pull request was merged), `css` (`DS` for `hugolify-theme-design-system`, `BS` for Bootstrap),
`hugo` and `go` (versions pinned in the site's `netlify.toml`), `modules` (number of updated modules),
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

For local runs, put them in a `.env` file: it is read by the CLI and never overrides the real environment.

## Security

- Commands run without a shell: config values cannot inject commands.
- The token is given to git through an HTTP header in the environment (like `actions/checkout`):
  it never appears in command lines, remote URLs, `.git/config` or the logs.
- Secrets are removed from the environment of third-party code: `npm install` scripts, PostCSS…
- Git hooks of the cloned sites are not run; the global git config is never modified.
- Only tracked files are committed in the sites; only the site's report paths in the maintenance repository.
- Logs mask the token and webhook URLs.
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
