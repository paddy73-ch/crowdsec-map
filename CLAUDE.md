# Instructions for Claude and other agents

- Never push directly to `main`: use a branch and a pull request (see `AGENTS.md`).

Rules for every pull request in this repository (details in CONTRIBUTING.md):

- Give the PR a Conventional Commit title (`feat:`, `fix:`, `perf:`, `docs:`, `chore:`, `ci:`, `refactor:`, `test:`, `build:`; `!` for breaking changes). The title becomes the squash commit and the changelog entry, so write it as a user-facing change in the imperative.
- Update the documentation in the same PR whenever behaviour, settings, environment variables, API endpoints, Docker/Compose or Unraid setup change: `README.md` and `docs/` (keep English and German files in sync).
- Never edit `CHANGELOG.md` or the `version` in `package.json` by hand. release-please generates both in its release PR.
- Tags are plain `vX.Y.Z`; merging the release PR publishes image tags `X.Y.Z`, `X.Y` and `latest`.
- Release PR (`chore(main): release x.y.z`): it is opened by a bot, so its required checks often do not start ("waiting for approval"). Close and reopen it (or click "Approve workflows to run"), wait until all checks are green, then squash-merge. Never bypass the checks with admin rights.
- Repo convention: squash merge, delete the branch afterwards.
