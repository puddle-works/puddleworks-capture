# Reservoir combined release candidate

**Preparation only. This is not a built or deployable release.** Do not sign
in, create credentials, deploy or touch Box data under this document, except
for the single approved run in step 1 below. Within that run, a package pull
that needs a signed-in account is a further, separate approval (step 2). The
combined build and its exact package archives have not yet been tested.

## Words used here

- **Hub:** the one shared server that holds Capture, the request cache and the
  work queue, so Amp threads and Herdr take work from one place.
- **Serve:** `swamp serve`, the Swamp program that runs a repository as a
  server other machines can call.
- **Box:** an always-on Amp machine where the hub would run. Nothing here
  touches it.
- **Desk pin:** the exact Swamp and package versions the Mac's Capture Desk is
  fixed to. Nothing here changes them.
- **Loopback:** an address only reachable from the same machine
  (`127.0.0.1`), so the test cannot be reached from outside.
- **Principal:** the login a call runs as, such as `user:amp`.
- **Stand-in token:** a test-only server token for a made-up principal,
  minted for this run and revoked at its end.
- **Extension lock and integrity evidence:** the record Swamp writes when it
  installs a package, naming the exact version and content hash it installed.

## Candidate inputs

- **Swamp, Linux x64:** `20261223.084708.0-sha.ca29c55a`, binary SHA-256
  `a42872975085f91b5cd068c171bd5fab656bebace7a0a3ddc86f6ceb196f28fe`.
- **Capture:** `@puddleworks/capture@2026.12.25.1`, the reviewed build at
  commit `b7cf10102ef206ec64b0f1b28651fc223913d553`, content hash
  `c781532b96e529a3851d904869168d14b3da0ebe7076228b7ff18310c9a2104c`. Its
  review is
  `swamp-extension-review/_puddleworks_capture-c781532b96e529a3851d904869168d14b3da0ebe7076228b7ff18310c9a2104c.json`.
- **Work queue:** `@puddleworks/agent-exchange@2026.12.24.3`, the reviewed
  build at commit `9c457ae297b98645981e058652ecbb64368c1005`, content hash
  `67f658055dca10a7b01bb898db37673fcc88e9596accc9c4971af8bc6a5fd26d`, with
  its review in agent-exchange's `swamp-extension-review/` folder. The queue
  behavior inside it reports `2026.12.24.2`: that is the version of the
  queue's saved-data format, which changes only when the data changes, not the
  package version.
- **Hub sender:** `docs/hub/send.sh` from Capture commit `b7cf101`, SHA-256
  `9333129fe8dc4d17016ccefc30a3367762289d4909eb073fb1a323d78c836b03`. Swamp
  packages carry no shell scripts, so the sender is not in any package and is
  pinned by this hash instead.

If any installed content hash or file hash differs from the value above, stop:
it is not the reviewed build.

### Which Swamp version counts

Three Swamp versions appear in this repository, and they mean different things:

- This candidate's `20261223.084708.0-sha.ca29c55a` is authoritative **for
  this combined build only**. It is the binary the earlier signed-in local
  test used, against Capture `47e8092` and agent-exchange `0bb6072`. That
  test passed setup, workflow validation, readiness and the no-token refusal;
  its server-down check was not proven because of a script fault. It was
  reported to the portfolio manager and is not recorded in this repository.
  The revised local test, `docs/hub/localtest.sh`, was last reviewed at
  commit `efc1f1b`. Commit `5551d39` holds its partial fixes and has not been
  reviewed. Both are on the `puck/reservoir-localtest` branch, which is held
  and not pushed. The test has not run.
- `.swamp.yaml` names `20261124.144210.0`, which CI installs. It stays as it
  is; changing it, or aligning it with this candidate, needs its own reviewed
  change.
- [ADR-0034](../adr/0034-reservoir-one-list-from-many-machines.md) records
  `20261218.161037.0` as the version used in the 18 December Box test. It is
  history, not a pin.

The registry reports no extension dependencies for either hub package. That does
not prove the installed archive, its transitive runtime dependencies, or the
Capture app work with this binary. Do not substitute source copied from a
checkout and call it a test of these packages.

## One repository, three behaviors

The proposed candidate uses one Swamp repository and one serve. It installs both
pinned packages, Capture and agent-exchange, and creates these behaviors in that
repository:

| Name                   | Type                                | Purpose                                       |
| ---------------------- | ----------------------------------- | --------------------------------------------- |
| `capture`              | `@puddleworks/capture/requests`     | Main Capture record and the app's steps.      |
| `capture-hub`          | `@puddleworks/capture/hub`          | Read-only request cache populated by senders. |
| `agent-exchange-queue` | `@puddleworks/agent-exchange/queue` | Claims, leases and liveness.                  |

The installed Capture app and its `@puddleworks/capture-app-step` workflow use
`capture`; the cache workflows use `capture-hub`; the five queue workflows use
`agent-exchange-queue`. App approval, grants and the behavior configuration
belong to the target repository. The example grants in each source repository
are not a combined production policy.

## Build and review gates

1. **Approval for one run.** Independently review the exact disposable build
   and integration test first. Then the owner's approval of one signed-in run,
   relayed by the portfolio manager, must be recorded with its link, scope and
   time before anything signs in. The test binds only loopback, uses synthetic
   records and stand-in tokens, and does not read or change a Box, the Mac or
   live data. Swamp's sign-in host is `swamp-club.com`; registry, CDN and
   dependency destinations are not fully listed, and the approval request must
   say so. Any retry, and any further signed-in step, including the backup
   rehearsal in step 4, needs a fresh approval relayed the same way.
2. **Build.** Create a new private scratch directory and set `HOME`,
   `SWAMP_HOME` and every other folder the run writes inside it, so step 5's
   deletion removes them all. Initialize a Swamp repository there with the
   binary above after checking its SHA-256. Package pulls follow the owner's
   Y473 rule: nothing is downloaded while a Swamp credential is in the
   environment, and a pull that needs a signed-in account is its own gate for
   the owner. Pull the two exact packages above into the **same** repository
   with `@name@version`, and keep
   the extension lock and integrity evidence. Compare each installed content
   hash with the value above. Copy `send.sh` from commit `b7cf101` and check
   its SHA-256. Create the three named behaviors, validate the required
   workflows and enable the app. Fail rather than accept a different version
   or hash, a missing app, an unknown dependency or a failed integrity check.
3. **Test together.** Exercise the app's workflow, cache and queue together
   with authorized and unauthorized synthetic principals. Check persistence
   after restart and the no-token refusal. The server health check while up
   and down waits for a reviewed, pinned health tool (LT-01, the open finding
   that no reviewed, dependency-pinned health check exists yet); until one
   exists, record that check as not done rather than using an unpinned tool.
4. **Record and review.** Record the exact built artifacts, package and binary
   checksums, build inputs, policy and test results. Independently review
   those exact bytes before calling them a deployable release. Decide the
   separate app's persistent directory and rehearse backup and restore on
   scratch data first, under its own approval.
5. **End of run, whether it passed or failed.** Stop at the first failure.
   Save the evidence without secrets, revoke every stand-in token the run
   minted, sign Swamp out, delete the scratch directory the run created
   (including the `HOME` and `SWAMP_HOME` inside it), and
   report the result and any unfinished cleanup to the portfolio manager.

This candidate does not approve publication, a Box start or deploy, a login,
secret storage, a Desk pin change or a live data move. The deployment, Amp
login and Desk cutover runbooks (`docs/hub/deploy-runbook.md`,
`docs/hub/amp-login-runbook.md` and `docs/hub/desk-cutover-runbook.md`, at
commit `dc42415` on the `puck/reservoir-runbooks` branch, held and not pushed)
remain drafts until their prerequisites pass.
