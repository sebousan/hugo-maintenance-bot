# Changelog

## 2.5.0

### Features

- **Node packages updated** too, when the site has a `package.json`: after the locked install, `yarn upgrade`,
  `npm update` or `pnpm update`, within the ranges of the `package.json` (never a new major version of a
  `^` range). The report, the pull request and the notification list each direct dependency whose version
  changed, before and after (linked to npm), like the modules; a change of indirect dependencies only is
  mentioned. New front matter field `packages`: number of updated direct dependencies.
- An update of the packages alone opens a pull request, like one of the modules. The commit and the pull
  request are named after what changed: "chore: update Hugo modules and packages (date)".
- The "before" build uses the packages of the branch: its `node_modules` is kept aside before the update,
  so that the comparison shows what the packages changed too.

### Fixes

- A lock file rewritten by the install (out of sync with the `package.json`) was committed in the pull
  request without being reported. It is now part of the reported update of the packages, or put back
  when that update fails.
- The report of a failed run shows the versions found before the failure, whatever the step that failed
  (only a failed build did).

### Changes

- A failed install or update of the packages leaves them as they were: the modules are updated anyway,
  and the report says why.
- Every site with a `package.json` installs its dependencies, even without module update: finding the
  package updates needs it, runs are a bit longer.
- Titles: report "Update (date)" (was "Module update"), notification "… — maintenance update", job
  summary "Hugo maintenance — date".

### Refactoring

- `updateModules.js` split into steps: `cloneSite`, `updateModules`, `updatePackages`, `buildSite`.
  Node packages in `utils/packages/` (`utils/build/dependencies.js` removed).

## 2.4.0

### Features

- **Interaction checks**, before and after the update, on every page and device: what a static screenshot
  cannot see. A regression fails the update (the pull request is left open), like a visual difference.
  Each check is a file of `src/checks/`, listed in `src/checks/index.js`: easy to add or remove one.
  - Menus: each toggle with `aria-expanded` in the header or the navigation must still open. The opened
    menu is screenshotted and shown in the report.
  - JavaScript errors: a new error after the update (not compared against the live site).
  - Files: a CSS, JavaScript or font file of the site that fails after the update (fingerprints ignored).
  - Forms: a form that disappears, or whose action, method or fields change. Never filled, never sent.
- **Form providers**, in `src/checks/forms/providers/` (easy to add or remove one), checked without
  sending anything; a problem raises an alert, it does not block the update:
  - Netlify Forms: a `name`; processed in production (the live page no longer carries `data-netlify`);
    with a Netlify token, registered in Netlify with the same fields.
  - Brevo: `EMAIL`, `locale` and `email_address_check` fields; the endpoint answers.
  - Mailchimp: `u` and `id` parameters, `EMAIL` field, `b_…` honeypot; the endpoint answers; with a
    Mailchimp key, the audience exists.
  - Other: an external endpoint must answer (`HEAD`); an endpoint of the site is not called.
- **Per-site secrets**: `NETLIFY_AUTH_TOKEN_<SITE>` and `MAILCHIMP_API_KEY_<SITE>` win over the shared
  `NETLIFY_AUTH_TOKEN` and `MAILCHIMP_API_KEY`. Without them, the API checks are skipped. See the README,
  Secrets. Optional `netlify.siteId` in a site config, when the project is not found from `website.url`.

### Security

- Every variable named like a secret (`TOKEN`, `API_KEY`…) is masked in the logs, not only a fixed list.

### Refactoring

- `src/utils/` grouped in folders: `build/`, `compare/`, `config/`, `git/`, `modules/`, `report/`,
  `toolchain/`. `updateModules.js` split: build before the update and Node dependencies in `utils/build/`.
- `.claude/settings.local.json` ignored by git.

## 2.3.1

### Fixes

- The visual comparison tolerates up to 1 % of different pixels (it was 0.5 %) before flagging a page.
  Pages with rendering noise (images, carousels, anti-aliasing) went over 0.5 % without any real
  regression, and failed the update for nothing.

## 2.3.0

### Features

- Each site is built with the Dart Sass version it is deployed with: `DART_SASS_VERSION` of its
  `netlify.toml`. Hugo compiles Sass with the `sass` of the PATH, and recent Hugo versions need it: without
  it, the build of a site on Hugo 0.172 failed ("no Dart Sass binary found in $PATH"). That version is
  downloaded once from the Dart Sass GitHub releases, checked against the SHA-256 GitHub records for it, and
  cached in `<cache>/dart-sass/<version>/`. Without a pinned version, or if the download fails, the builds
  use the `sass` of the PATH, if any.

## 2.2.0

### Features

- "Before" screenshots from the branch built before the update (its `go.mod` and `go.sum`), the same way
  as after it, instead of the live site: the comparison only shows what the modules changed. The live
  site stands in when the branch does not build.
- A page captured neither before nor after the update is no longer a difference: it is listed as
  "not checked" (probably missing from the site: check `website.pages`) in the report, the pull request,
  the notification and the job summary.
- No second pull request on top of an open one: a site whose previous update is still open
  (`mods-update-*` branch) is postponed, with a `Pending` trace linking that pull request.
- Module changes: the report and the pull request link the changes of each GitHub module and quote the
  breaking changes announced by the release notes between both versions, plus any new major version.
  They are notified, and counted in the `breaking` front matter field.
- `--pull-requests` also follows up the reports written before the `pullRequest` field (the URL is read
  from their body, and the field added). A resolution older than 7 days is recorded without notification.

## 2.1.0

### Features

- `--pull-requests`: follows up the pull requests left open by failed updates (`Fail` reports). One
  merged or closed since is recorded in its report (`resolution: merged | closed`, `resolvedAt`), the
  reports are pushed in one commit and each resolution is notified: merged in green, closed in red.
  Meant for a frequent, light scheduled job (see `examples/pull-requests.yml`).

## 2.0.1

### Fixes

- Report push to the maintenance repository: the rebase on commits pushed during the run now uses the bot
  identity (CI runners have none), and a failed rebase is aborted instead of blocking the commits of the
  next sites. The cause of a failed push is logged.
- A site updated successfully whose report could not be pushed is no longer reported as an error: it is
  flagged ("Report not pushed") in the logs and the job summary, and the CLI exits with code 1.

## 2.0.0

### Breaking changes

- Node.js ≥ 22 (was ≥ 18).
- Each site is updated and built with the Hugo version it is deployed with (`HUGO_VERSION` of its
  `netlify.toml`), downloaded from the Hugo releases, checked and cached. `--system-hugo` keeps the
  previous behaviour (the `hugo` of the PATH).
- Every run leaves a report and commits it to the maintenance repository, also when nothing was updated
  (`status: Unchanged`) or when the run failed (`status: Error`): the maintenance website must handle
  these statuses.
- Site configs are validated: an invalid config is reported as an `Error`, the other sites are still processed.
- The CLI exits with code 1 when a site failed or a config is invalid.
- `.env` is read by the CLI only: code calling `main()` sets its environment itself.
- `main()` takes options (`{ target, dryRun, systemHugo }`; a target string still works), returns one
  result per site and no longer exits the process.
- The package only exposes `main()` (`exports`): its internal modules can no longer be imported.
- `chalk` and `dotenv` are no longer dependencies.

### Features

- `autoUpdate: false` in a site config: the site is never processed in CI (even when targeted by name);
  locally, it is processed only when targeted by name.
- `version` in a site config (Hugolify major version), with a warning when it does not match `go.mod`.
- `--dry-run`: update, build, screenshots and report only, without push, pull request, merge, commit or
  notification.
- New report front matter: `version`, `theme` and `admin` (Hugolify versions on the branch), `css`
  (`DS` or `BS`), `hugo` and `go` (versions of production), `modules`, `pullRequest`.
- A report without update or on error never overwrites the update report of the same day.
- Recap table in the GitHub Actions job summary, logs grouped by site.
- A warning when a site is built with another Hugo minor version than production.

### Fixes and security

- Commands run without a shell; the GitHub token goes through an HTTP header in the environment, never
  in command lines, remote URLs, `.git/config` or logs; secrets are removed from the environment of
  third-party code (`npm install` scripts, PostCSS…); git hooks of the cloned sites are not run.
- Build errors are reported with their cause (from stdout and stderr, module cache paths shortened).
- Screenshots: one browser context per device, media blocked, fonts awaited, animations disabled;
  an HTTP error counts as a failure.
- Comparison: a change of page size counts as a difference, a missing screenshot is reported, diff
  images are kept for the flagged pages only.
- Pull requests are merged once GitHub reports them mergeable.
- The local static server blocks path traversal and serves the 404 page.
- Commits to the maintenance repository retry with a rebase when another run pushed meanwhile.
