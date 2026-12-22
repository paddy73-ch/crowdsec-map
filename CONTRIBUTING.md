# Contributing

## Pull request rules

1. **Title in Conventional Commit format.** The squash-merge commit takes the PR title, and release-please builds the changelog and the next version from it. The `PR title` check fails otherwise.
   - `feat: add X` (minor), `fix: correct Y` (patch), `perf: ...` (patch), `feat!: ...` (major)
   - `docs:`, `chore:`, `ci:`, `refactor:`, `test:`, `build:` do not release on their own
2. **Documentation in the same PR.** Changes to behaviour, settings, environment variables, Docker or Unraid setup need matching updates in `README.md` and `docs/` (English, and the German `*-de.md` file where one exists). The `Docs hint` check warns when code changed but no documentation did.
3. **Do not edit `CHANGELOG.md` or the version in `package.json`.** release-please does that in its release PR.
4. Squash-merge. Delete the branch afterwards.
5. Dependencies: Dependabot opens weekly PRs for npm, the Dockerfile and GitHub Actions (`.github/dependabot.yml`). `vite` and its plugin are devDependencies, so the production image only contains runtime packages. Check with `pnpm audit --prod`.

## Frontend layout

The React app lives in `src/`. `main.jsx` only mounts `App.jsx`; everything else is split by purpose:

- `components/`: toolbar, sidebar, drawers, modals and other building blocks.
- `views/`: the History, Protection, Decisions and Whitelists pages.
- `map/`: the world map and timeline. The map (with the country shapes) and the settings and changelog modals are lazy-loaded, so they stay out of the first bundle.
- `lib/`: constants, formatting, storage and data helpers without UI.

## Texts and languages

Every text in the interface goes through `t()` from `src/i18n/index.js` (`tp()` for singular and plural). The English text is the key; the German text goes into `src/i18n/de.json` in the same pull request. `pnpm test` fails when one is missing. See [docs/languages.md](docs/languages.md).

## Checks

The `CI` workflow runs `pnpm audit --prod`, `pnpm lint`, `pnpm build` and `pnpm test` on every pull request. Run `pnpm test` locally (Node 24 or newer, as in `engines`; the Docker image uses `node:24-alpine`, `node --test`). Tests live in `test/*.test.js` and cover pure functions; when you add logic to `server/`, add a test next to the existing ones.

## Release flow

Merge feature PRs into `main`. release-please opens or updates the "chore(main): release x.y.z" PR. Merging it creates tag `vX.Y.Z`, the GitHub release and the image tags `X.Y.Z`, `X.Y`, `latest`. Details are in the README section "Releases and Changelog".

The release PR is opened by a bot, so its required checks (`PR title`, `Lint, build and test`) often show "waiting for approval" and do not start. Click **Approve workflows to run**, or close and reopen the PR; once all checks are green, squash-merge it. Never bypass the checks with admin rights.

In Claude Code, `/release-please status` shows the current release and the open release PR, `/release-please create` re-runs the release workflow (Actions → Release → Run workflow does the same), and `/release-please merge` merges the release PR (see `.claude/commands/release-please.md`).
