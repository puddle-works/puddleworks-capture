#!/usr/bin/env bash
# The publish dry run (#89): builds the archive and runs the registry's checks
# read-only, pushing nothing. Fails on anything that would stop a publish,
# except that the manifest's version is already published: that is so on
# every pull request but a release's, which is the one that bumps it.
# Warnings are listed, not failed: the owner accepts them when he publishes.
#
#   .github/scripts/publish-dry-run.sh   (from the repository root)
#
# Needs swamp signed in (SWAMP_API_KEY and SWAMP_SIGNIN_TOKEN in CI).
set -euo pipefail

out=$(mktemp)
trap 'rm -f "$out"' EXIT
swamp --no-telemetry extension push manifest.yaml --dry-run --yes --json \
  >"$out" || true

# No registry checks means the archive or its audit failed before them.
jq -s -e 'map(select(has("registryChecks"))) | length == 1' "$out" \
  >/dev/null || {
  cat "$out" >&2
  echo "The publish dry run failed before the registry checks." >&2
  exit 1
}
jq -s -r '.[] | select(has("registryChecks")) |
  "content hash \(.contentHash)",
  (.registryChecks[] | "\(.name): \(.status) - \(.message)"),
  (.unresolvedWarnings[]? | "warning \(.ruleId): \(.message)")' "$out"
jq -s -e '[.[] | .registryChecks[]?
  | select(.status != "passed" and .name != "version-exists")] | length == 0' \
  "$out" >/dev/null || {
  echo "A registry check failed." >&2
  exit 1
}
