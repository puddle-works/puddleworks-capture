# Reservoir two-source check

**Static review only; AG7 is not verified.** The source code is consistent with
preserving a request's source and number in the hub, but neither the sender nor
the hub has been exercised together with two independent Captures in this check.
Matching request IDs are incorrectly labeled as a move between sources. The
version of [ADR-0042](../adr/0042-reservoir-copies-two-independent-captures.md)
last changed in `f83d695` describes the earlier plan. A later revision on the
Reservoir claim branches records the claim route below.

This report reviews Capture at `f83d695`, before any change for this check. A
later offline test attempt used the same implementation at report head
`d859178214f55232a706b9b71b61ba32e3fc9313`. It does not approve a Box action,
sign-in, deployment, Desk change, download, or publication. It changes no
implementation.

## What the source shows

| AG7 step              | Static evidence                                                                                                                                                                                                                                                   | What still needs a test                                                                                                                                                                                  |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Number at each source | Capture numbers requests from the numbers in its own store; its list summary includes that stored number. See [`numberRequests` and `create`](../../extensions/models/_lib/capture/services.ts) and [`toSummary`](../../extensions/models/_lib/capture/views.ts). | Create requests in two independent Captures and show that both can have `#1`, without either source changing the other.                                                                                  |
| Send each source      | [`send.sh`](send.sh) reads `scope=shared`, passes the returned list and `CAPTURE_MACHINE` to the hub receive workflow, and keeps a checkpoint in `CAPTURE_STATE`. Each sender needs its own state directory and appropriate configuration.                        | Exercise both `mac-desk` and `amp-box`, with independent checkpoints and source lists, through the sender and hub together.                                                                              |
| Attribute a send      | The [receive workflow](../../workflows/workflow-capture-hub-receive.yaml) passes `run.initiatedBy`; the [hub](../../extensions/models/capture_hub.ts) refuses a machine name that differs from that identity.                                                     | Verify the actual workflow and authorization path with separately scoped identities when a safe test is authorized. The fake hub tests pass identities directly and do not prove runtime authentication. |
| Keep and list copies  | The hub stores each row by machine and request ID, retains the source's supplied number, and formats a reference from machine and number. A full send marks omitted rows gone only for its own machine.                                                           | Check two sources with overlapping numbers and different request IDs; update or fully refresh one source and verify the other's rows and numbers remain unchanged.                                       |
| Show possible repeats | The hub compares titles across machines to flag likely repeats.                                                                                                                                                                                                   | Check both a likely repeat and an unrelated control across the two sources. The same-ID case below needs a separate resolution.                                                                          |

## Matching IDs produce a false move label

The hub's list groups live rows by request ID alone, picks the newest, and sets
`movedTo` on rows from other machines. It also excludes a same-ID row from
`likelyRepeats`. These are source-code observations, not a test result in this
round. Independent sources can have the same ID, so a matching ID does not
establish a move.

The earlier Y662 (b) no-handover rule was replaced by Y685 (a). Builders claim
on Reservoir, and the source's sender picks up each claim on its next send. The
source Capture applies or refuses it. Request copies remain read-only, and a
claim does not move a request to another Capture. Y686 (a) adds a Reservoir-only
`Claimed` status while the source has not confirmed the claim. The claim's lease
lasts while the builder reports it is alive and lapses if those reports stop.
Once the source applies the claim, the copy shows `Building`; if the source
refuses, Reservoir shows `Claim refused` and a reason. The claim list and pickup
are not built or tested.

The existing [hub unit test](../../extensions/models/capture_hub_test.ts)
explicitly expects `mac-desk #7` to point to `studio #3` when the two rows have
the same ID and the latter is newer. Its fixture represents the earlier move
design; it does not prove that independent Captures moved a request. A code fix
and its regression test need their own authorized work item.

## Existing tests and the missing combined check

**Could not run offline:** the hub, sender, and read-contract test attempts at
`d859178` stopped during dependency loading, before any test ran. The coverage
below describes assertions in source, not passing results.

- [Capture read-contract tests](../../tests/request_read_contract_test.ts) cover
  a source list's numbers, the shared scope, and the `changedSince` boundary
  using a fake Capture. They do not exercise two source stores with a sender and
  hub.
- The hub unit tests cover source-qualified references, separate machine/ID
  pairs, refusal of another machine's send, and one source's full send leaving
  another's rows alone. They use a fake Swamp context and `mac-desk` plus
  `studio`, not the requested `mac-desk` and `amp-box` integration.
- The [sender tests](../../tests/hub_send_test.ts) cover a first full send, a
  later incremental send, truncation and refusal, using a stand-in command that
  returns prepared answers instead of real Swamp and one `mac-desk`
  configuration. They do not send to the hub type or assert the preserved source
  number across two senders.

A later synthetic combined check should use two sources with an overlapping
number and asymmetric extra requests, independent sender state, a source update
and a full refresh, and both similar and dissimilar titles. It should also
exercise matching IDs without claiming that a request moved. That check needs an
approved safe execution route; this report does not authorize one.

## Execution is blocked

Earlier isolated attempts without signing in stopped on missing `@std/testing`
and `@std/path` cache entries. The later attempt used a fresh private Deno cache
populated from the supplied pinned archive. Its digital fingerprint (SHA-256)
was `8cfc24cd3076d8aecd4ebc6669d6dcbb497e7542e568052b759b3bd3ed9ba35b`. A second
fingerprint, of the sorted list of 99 file paths and their contents'
fingerprints, was
`cf87fa899c5ae19b17bb8de77554e2b9b2e743d314d565aadfee49e602fade03`. Both matched
the supplied values. With no network access, each of the hub, sender, and
read-contract test commands stopped because the cache lacks `@std/assert`
1.0.19's directly imported `mod.ts`. None ran a test; further missing packages
or files may remain. Nothing was downloaded during these attempts.

The lock file, `deno.lock`, records pinned package versions and expected hashes.
An additional check without signing in found that the existing local
standard-library cache's `@std/assert` 1.0.19 `mod.ts` matches the package
manifest pinned in the lock file. The local npm cache lacked six packages needed
by the read-contract test: `ajv` 8.17.1, `ajv-formats` 3.0.1, `fast-deep-equal`
3.1.3, `fast-uri` 3.1.9, `json-schema-traverse` 1.0.0, and `require-from-string`
2.0.2. That check stopped without rerunning the tests or fetching dependencies.
The same local npm cache held `zod` 4.6.7's package description and entry files,
but their integrity was not verified. The combined run of all three test files
needs zod because `capture_hub.ts` and `capture.ts` import it. The sender test's
direct imports and stand-in for Swamp do not establish that it needs zod on its
own. The rest of the packages and files needed by the tests were not verified,
so this list may not be exhaustive.

Y735 (a) approved one pinned, credential-free fetch of the six named npm
packages. The actual fetch brought seven packages, including zod 4.6.7, and the
coordinator supplied their unpacked files. Only the six named packages are
cleared for use. They arrived without their original package archives, so the
hub cannot yet independently verify them against the lock file. A new pinned
fetch that keeps the six package archives awaits the owner's decision (Y747);
nothing has been fetched for it.

The zod files and 33 `@std/assert` and `@std/internal` files were outside Y735's
approval and remain quarantined and unused while the owner decides whether to
keep or delete them (Y742). The 33 standard-library files arrived under Y741, a
handover approval later withdrawn. Approving Y747 alone would not make the tests
runnable: zod and the missing standard-library files still need a cleared,
verified source. No test has run with these fetched files.

The earlier local Swamp setup required sign-in, which remains on hold. A
complete verified offline cache or another separately authorized route is needed
before the tests can run. Passing these tests alone, which check individual
parts or use stand-ins, would not prove the two-source sender-to-hub integration
or its authentication path.
