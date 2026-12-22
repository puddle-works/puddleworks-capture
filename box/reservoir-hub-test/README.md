# Reservoir hub test on an Amp Box

This folder is a throwaway test, not part of Capture. It checks whether
Reservoir's planned hub, a `swamp serve` that people sign in to with their
swamp-club account and machines send to with their own server tokens, can run on
an Amp Box behind its `onamp.dev` address. Mark approved a test on 18 Dec 2026:
the existing personal b1.tiny Box `mellens/reservoir-test`, started for two
hours. Whether to keep a hub on a Box is his separate decision.

## What runs

- `start.sh` starts `swamp serve` with swamp-club sign-in (`--auth-mode oauth`).
  Anyone in the puddleworks collective may sign in. The usernames in the
  `HUB_ADMINS` setting are admins.
- `hub/workflows/` holds two test workflows. `receive` checks that a note
  arrived, and that the `machine` it names is the login that started the run, as
  the real hub will. `long-run` waits silently for a given number of seconds, to
  see how long `onamp.dev` keeps a quiet connection open.
- `hub/grants/receive.yaml` lets two test machines, `user:mac-desk` and
  `user:studio`, run `receive` and nothing else. An admin mints each machine's
  server token on the hub. People get no grant. Shell commands (`command/shell`,
  which `long-run` uses) are admin-only.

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
```

The command prints a code to approve on swamp-club.com. A machine sends with its
own token instead (see below for what a wrong token looks like):

```sh
swamp workflow run receive --input machine=mac-desk --input note=hello \
  --server wss://reservoir-hub--mellens.onamp.dev --token-file mac-desk.token
```

## What the test on 18 Dec 2026 found

The hub ran on the b1.tiny Box for two hours and passed: remote runs over
`wss://`, machine tokens alongside swamp-club sign-in, idle connections and
memory (serve peaked at 287 MB of 2 GB). Device sign-in reached swamp-club's
code but wasn't approved, so it is checked when the real hub is deployed. See
ADR-0034 in `docs/adr/` for the details.

**A wrong or missing token looks like the hub is down.** onamp.dev turns serve's
refusal into HTTP 502, and the swamp CLI retries for 120 seconds before saying
"serve was still unavailable after retrying for 120s". If
`https://reservoir-hub--mellens.onamp.dev/ready` answers 200 at the same time,
the hub is up: check the token file, or run `swamp auth server-login` again.
