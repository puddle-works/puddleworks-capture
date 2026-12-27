# Reservoir two-source check

**Static review only; AG7 is not verified.** The source code is consistent with
preserving a request's source and number in the hub, but neither the sender nor
the hub has been exercised together with two independent Captures in this check.
Matching request IDs can be incorrectly labeled as a move between sources.
[ADR-0042](../adr/0042-reservoir-copies-two-independent-captures.md) and its
Y685 amendment keep the source requests in their own Captures.

This report reviews Capture at `f83d695`, before any change for this check. It
does not approve a Box action, sign-in, deployment, Desk change, download, or
publication. It changes no implementation.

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
round. Independent sources can have the same ID without a transfer, and a claim
under Y685 (a) is not a transfer either. A matching ID alone does not justify
the move label.

The existing [hub unit test](../../extensions/models/capture_hub_test.ts)
explicitly expects `mac-desk #7` to point to `studio #3` when the two rows have
the same ID and the latter is newer. Its fixture represents the earlier move
design; it does not prove that independent Captures moved a request. A code fix
and its regression test need their own authorized work item.

## Existing tests and the missing combined check

**Could not run offline:** the hub and sender test attempts stopped during
dependency loading. The read-contract tests were not attempted in this round.
The coverage below describes assertions in source, not passing results.

- [Capture read-contract tests](../../tests/request_read_contract_test.ts) cover
  a source list's numbers, the shared scope, and the `changedSince` boundary
  using a fake Capture. They do not exercise two source stores with a sender and
  hub.
- The hub unit tests cover source-qualified references, separate machine/ID
  pairs, refusal of another machine's send, and one source's full send leaving
  another's rows alone. They use a fake Swamp context and `mac-desk` plus
  `studio`, not the requested `mac-desk` and `amp-box` integration.
- The [sender tests](../../tests/hub_send_test.ts) cover a first full send, a
  later incremental send, truncation and refusal, using a stub Swamp command and
  one `mac-desk` configuration. They do not send to the hub type or assert the
  preserved source number across two senders.

A later synthetic combined check should use two sources with an overlapping
number and asymmetric extra requests, independent sender state, a source update
and a full refresh, and both similar and dissimilar titles. It should also
exercise matching IDs without claiming that a request moved. That check needs an
approved safe execution route; this report does not authorize one.

## Execution is blocked

Before this static-only instruction, an isolated, signed-out `--cached-only`
attempt to start the hub tests failed because the local cache lacks
`@std/testing` 1.0.21. A separate sender-test attempt failed because the cache
lacks `@std/path` metadata. Neither test ran. No dependency was downloaded. The
earlier local Swamp setup required sign-in, which remains on hold. A verified
offline cache or another separately authorized route is needed before the test
can run; a passing unit test alone would not prove the two-source sender-to-hub
integration.
