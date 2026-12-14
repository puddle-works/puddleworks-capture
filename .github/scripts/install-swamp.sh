#!/usr/bin/env bash
# Installs the swamp CLI at the version .swamp.yaml names, from swamp's own
# GitHub release, and checks it against the release's checksums before it
# runs. Nothing is piped into a shell, and no swamp-club login is needed.
#
#   .github/scripts/install-swamp.sh <dir>
#
# Needs gh, signed in (GH_TOKEN in CI). Writes <dir>/swamp.
set -euo pipefail

dir=${1:?Say where to put swamp}
version=$(sed -n 's/^swampVersion: *//p' .swamp.yaml)
[[ $version =~ ^[0-9]{8}\.[0-9]{6}\.[0-9]+$ ]] || {
  echo ".swamp.yaml names no swamp version I can read: '$version'" >&2
  exit 1
}

# Release tags add the commit, as v<version>-sha.<commit>.
tag=$(gh api "repos/swamp-club/swamp/git/matching-refs/tags/v$version-" \
  --jq '.[].ref | sub("^refs/tags/"; "")')
[[ $(wc -l <<<"$tag") -eq 1 && -n $tag ]] || {
  echo "Found no single swamp release for $version: '$tag'" >&2
  exit 1
}

work=$(mktemp -d)
gh release download "$tag" -R swamp-club/swamp -D "$work" \
  -p swamp-linux-x86_64 -p checksums.txt
(cd "$work" && grep ' swamp-linux-x86_64$' checksums.txt | sha256sum -c -)
mkdir -p "$dir"
install -m 0755 "$work/swamp-linux-x86_64" "$dir/swamp"
rm -rf "$work"
"$dir/swamp" --no-telemetry --version
