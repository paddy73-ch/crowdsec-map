# Instructions for AI coding agents (Kilo, Codex, Claude and others)

- Never commit or push directly to `main`. Work on a branch and open a pull request; it is squash-merged.
- Give the PR a Conventional Commit title (`feat:`, `fix:`, `perf:`, `docs:`, `chore:`, `ci:`, `refactor:`, `test:`, `build:`). Small fixes and UI tweaks are `fix:`, not `feat:`.
- Update `README.md` and `docs/` (English and German) in the same PR when behaviour or settings change.
- Never edit `CHANGELOG.md` or the `version` in `package.json`; release-please does that.
- Do not commit local agent files (`.kilo/`, plans, scratch notes) or copies of documents.
- Release PR (`chore(main): release x.y.z`): it is opened by a bot, so its required checks often do not start ("waiting for approval"). Close and reopen it (or click "Approve workflows to run"), wait until all checks are green, then squash-merge. Never bypass the checks with admin rights.
- Run `pnpm lint`, `pnpm test` and `pnpm build` before pushing.

More detail: `CLAUDE.md` and `CONTRIBUTING.md`.
