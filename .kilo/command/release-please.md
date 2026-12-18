---
name: release-please
description: Trigger or check release-please release PR
---

```bash
#!/bin/bash
set -euo pipefail

REPO="paddy73-ch/crowdsec-map"
ACTION="${1:-status}"

case "$ACTION" in
  status)
    echo "=== Current Release ==="
    gh release list -R "$REPO" --limit 1 --json tagName,createdAt --jq '.[] | "\(.tagName)\t\(.createdAt)"'
    echo
    echo "=== Commits since last tag ==="
    LAST_TAG=$(gh release list -R "$REPO" --limit 1 --json tagName --jq '.[].tagName')
    git fetch --tags origin >/dev/null 2>&1
    git log --oneline "$LAST_TAG"..origin/main 2>/dev/null | head -20 || echo "No commits or tag not found locally"
    echo
    echo "=== Release PR ==="
    gh pr list -R "$REPO" --state open --json number,title,headRefName --jq '.[] | select(.headRefName | startswith("release-please")) | "PR #\(.number): \(.title)"' || echo "No open release PR"
    ;;

  merge)
    PR_NUM=$(gh pr list -R "$REPO" --state open --json number,headRefName --jq '.[] | select(.headRefName | startswith("release-please")) | .number')
    if [ -z "$PR_NUM" ]; then
      echo "No open release-please PR found"
      exit 1
    fi
    echo "Merging PR #$PR_NUM..."
    gh pr merge "$PR_NUM" -R "$REPO" --squash --delete-branch
    echo "Release PR merged. Release workflow will publish tag and trigger Docker build."
    ;;

  create)
    echo "Triggering release-please workflow..."
    gh workflow run release-please.yml -R "$REPO" --ref main
    echo "Workflow triggered. Check Actions tab for progress."
    ;;

  *)
    echo "Usage: /release-please [status|merge|create]"
    exit 1
    ;;
esac
```
