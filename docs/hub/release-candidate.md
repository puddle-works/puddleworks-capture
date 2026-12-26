# Reservoir combined release candidate

**Preparation only. This is not a built or deployable release.** Initializing
the repository with the selected Swamp binary requires Swamp sign-in. Do not
sign in, create credentials, deploy or touch Box data under this document. The
combined build and its exact package archives have not yet been tested.

## Candidate inputs

| Input            | Exact candidate                            | Evidence and limit                                                                                                                                                                                    |
| ---------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Swamp, Linux x64 | `20261223.084708.0-sha.ca29c55a`           | Binary SHA-256 `a42872975085f91b5cd068c171bd5fab656bebace7a0a3ddc86f6ceb196f28fe`. This is the binary used for the earlier local check, not a claim that it supports every feature in this candidate. |
| Capture          | `@puddleworks/capture@2026.12.25.1`        | The public registry lists the requests behavior, hub cache, Capture app and hub workflows in this published version.                                                                                  |
| Work queue       | `@puddleworks/agent-exchange@2026.12.24.3` | The public registry lists the queue and its five workflows in this published version. The queue behavior itself reports version `2026.12.24.2`.                                                       |
| Test only        | `@puddleworks/serve-health@2026.12.22.1`   | The public registry lists this published version. It is not a production hub component.                                                                                                               |

The registry reports no extension dependencies for either hub package. That does
not prove the installed archive, its transitive runtime dependencies, or the
Capture app work with this binary. The registry's package versions are not proof
that a local Git checkout has the same bytes as the published archives. Do not
substitute source copied from a checkout and call it a test of these packages.

## One repository, three behaviors

The proposed candidate uses one Swamp repository and one serve. It installs both
pinned packages and creates these behaviors in that repository:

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

1. Before any signed-in action, independently review the exact disposable build
   and integration test and obtain the owner's separate approval for one run.
   The test must bind only loopback, use synthetic records and stand-in server
   tokens, and not read or change a Box, Mac or live data. Swamp's sign-in host
   is `swamp-club.com`; registry, CDN and dependency destinations are not fully
   enumerated. Disclose this before approval.
2. In a new private scratch directory, initialize a Swamp repository using the
   binary above. Pull the two exact versions above into the **same** repository,
   with `@name@version`, and retain the resulting extension lock and integrity
   evidence. A version string alone does not pin archive bytes. Create the three
   named behaviors, validate the required workflows and enable the app in that
   disposable repository. Fail rather than silently accepting a different
   package version, missing app, unknown dependency or failed integrity check.
3. Exercise the app's workflow, cache and queue together with authorized and
   unauthorized synthetic principals. Check persistence after restart, the
   no-token refusal and health while up and down. The earlier local test
   validated only the cache and queue setup; it did not exercise all three
   together, and its down result is unproven.
4. Record the exact built artifacts, package checksums, Swamp binary checksum,
   build inputs, policy and tests. Independently review those exact bytes before
   calling them a deployable release. Decide the separate app's persistent
   directory and rehearse backup and restore on scratch data first.

This candidate does not approve publication, a Box start or deploy, a login,
secret storage, a Desk pin change or a live data move. The separate deployment,
Amp access and cutover runbooks remain drafts until their prerequisites pass.
