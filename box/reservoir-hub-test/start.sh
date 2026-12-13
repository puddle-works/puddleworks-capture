#!/bin/sh
# Starts the Reservoir hub test: swamp serve with swamp-club sign-in, behind
# onamp.dev. The release is read-only, so swamp's repository, data and config
# live in the deployment's data directory, which survives restarts.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
data=$AMP_DEPLOYMENT_DATA_DIRECTORY
repo=$data/repo

export PATH="$here/bin:$PATH"
export SWAMP_HOME="$data/swamp-home"
export SWAMP_CONFIG_DIR="$data/swamp-config"
mkdir -p "$SWAMP_HOME" "$SWAMP_CONFIG_DIR"

: "${HUB_ADMINS:?Set HUB_ADMINS to the swamp-club usernames of the hub admins}"

if [ ! -f "$repo/.swamp.yaml" ]; then
  swamp repo init "$repo" --tool none --no-vault --format 2
fi

# The workflows and grants come from the release on every start.
rm -rf "$repo/workflows" "$repo/grants"
cp -R "$here/hub/workflows" "$here/hub/grants" "$repo/"
chmod -R u+w "$repo/workflows" "$repo/grants"

host=${AMP_DEPLOYMENT_URL#https://}
host=${host%/}

exec swamp serve --repo-dir "$repo" --host 127.0.0.1 --port "$PORT" \
  --auth-mode oauth --admins "$HUB_ADMINS" \
  --allowed-collectives "${HUB_ALLOWED_COLLECTIVES:-puddleworks}" \
  --oauth-client-name reservoir-hub-box-test \
  --restricted-model-types command/shell \
  --trust-proxy --trusted-hosts "$host" --dashboard
