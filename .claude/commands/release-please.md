---
description: Check, re-run or merge the release-please release PR (status | create | merge)
argument-hint: "[status|create|merge]"
allowed-tools: Bash(gh:*), Bash(git:*)
---

Run the release action `$ARGUMENTS` (default `status`) for `paddy73-ch/crowdsec-map`.
Report the result briefly, in the user's language.

## status (default)

1. Latest release: `gh release list -R paddy73-ch/crowdsec-map --limit 1`
2. Commits on `main` since that tag: `git fetch --tags origin` then `git log --oneline <tag>..origin/main`
3. Open release PR: `gh pr list -R paddy73-ch/crowdsec-map --state open --json number,title,headRefName` and keep the entry whose branch starts with `release-please`. If there is none, say so.

## create

Re-run the release workflow without a code change (it updates or opens the release PR):
`gh workflow run release-please.yml -R paddy73-ch/crowdsec-map --ref main`
Then point to the Actions tab. This needs `workflow_dispatch` in `release-please.yml`.

## merge

1. Find the open release PR as in `status`. If there is none, stop and say so.
2. Show its number and title (the new version) and merge it: `gh pr merge <n> -R paddy73-ch/crowdsec-map --squash --delete-branch`
3. Tell the user that the release workflow now creates tag `vX.Y.Z` and builds the image tags `X.Y.Z`, `X.Y` and `latest`. Merging does not deploy to production.
