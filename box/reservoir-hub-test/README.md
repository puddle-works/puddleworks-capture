# Reservoir hub test on an Amp Box

This folder is a throwaway test, not part of Capture. It checks whether
Reservoir's planned hub, a `swamp serve` that people sign in to with their
swamp-club account, can run on an Amp Box behind its `onamp.dev` address. Mark
approved one short test on 13 Dec 2026: a personal b1.tiny Box, run for at most
four hours, then stopped. Whether to keep a hub on a Box is his separate
decision.

## What runs

- `start.sh` starts `swamp serve` with swamp-club sign-in (`--auth-mode oauth`).
  Anyone in the puddleworks collective may sign in. The usernames in the
  `HUB_ADMINS` setting are admins.
- `hub/workflows/` holds two test workflows. `receive` only checks that a note
  arrived. `long-run` waits silently for a given number of seconds, to see how
  long `onamp.dev` keeps a quiet connection open.
- `hub/grants/receive.yaml` lets collective members run `receive` and nothing
  else. Shell commands (`command/shell`, which `long-run` uses) are admin-only.

The Box's copy of the swamp binary comes from the machine that deploys (see
`.amp/box.yaml`). Because the release is read-only, `start.sh` keeps swamp's
repository, data and settings in the deployment's data directory, so they
survive restarts.

## How to use it

The Box needs two secrets on the deployment, which Mark types into Amp's secret
dialogs: a puddleworks collective `SWAMP_API_KEY` with the scopes `serve:*` and
`oauth:manage`, and `SWAMP_SIGNIN_TOKEN`. It also needs the setting
`HUB_ADMINS`. On its first start, serve uses the key to register its own
swamp-club sign-in client, named `reservoir-hub-box-test`.

From any machine with swamp installed:

```sh
swamp auth server-login --server wss://reservoir-hub--mellens.onamp.dev
swamp workflow run receive --input note=hello --server wss://reservoir-hub--mellens.onamp.dev
```

The first command prints a code to approve on swamp-club.com.
