# Reservoir two-source check

**The existing component tests pass; the combined two-source check remains
unverified.** The source code is consistent with preserving a request's source
and number in the hub, but neither the sender nor the hub has been exercised
together with two independent Captures in this check. Matching request IDs are
incorrectly labeled as a move between sources. The version of
[ADR-0042](../adr/0042-reservoir-copies-two-independent-captures.md) last
changed in `f83d695` describes the earlier plan. A later revision on the
Reservoir claim branches records the claim route below.

This report reviews Capture at `f83d695`, before any change for this check. A
later offline test run used the same implementation at report head
`d96b685b7c01b7f502c61569355cd2b484ece61e`. It does not approve a Box action,
sign-in, deployment, Desk change, download, or publication. This report changes
no implementation.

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
`likelyRepeats`. Independent sources can have the same ID, so a matching ID does
not establish a move.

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

The hub, sender, and read-contract tests passed offline at `d96b685`. They test
individual parts with fakes or stand-ins, not a combined two-source system:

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

## Offline component checks passed

At report head `d96b685b7c01b7f502c61569355cd2b484ece61e`, Deno's check passed
for all three files: the hub, sender, and read-contract tests. The subsequent
test run reported **13 passed, 14 steps, 0 failed**. The run used a private
temporary directory and a network-isolated, signed-out environment. Nothing was
downloaded during the run.

Earlier offline attempts stopped before tests while loading dependencies. An
initial handover included zod 4.6.7 and 33 standard-library files outside the
six-package approval; Y742 (a) later allowed them to be kept and used. The
original zod archive was not retained for a separate archive-hash check. Y747
(a) authorized a new credential-free fetch of the other six npm packages; each
archive's SHA-512 matched the lock file. Y803 (a) authorized the preact
handover.

Y827 (a) accepted offline provenance for that handover: the archive SHA-256 and
both packages' lockfile SHA-512 integrity strings matched, as did these locally
computed package-tree SHA-256 values:

- preact 10.27.3:
  `868832b7637fa99a1f25bb066a5120ce892ee126e80e214452f3c4a4b45efef1`.
- preact-render-to-string 6.8.2:
  `26c9dd832fa9728e98fc05f3731f1d17b5332663fb618c8c8c013eecd7b7a586`.

The fake hub and stand-in sender do not prove two-source sender-to-hub
integration end to end or authentication at runtime. The same-ID hub test still
expects the known false move label. The earlier local Swamp setup required
sign-in, which remains on hold.
