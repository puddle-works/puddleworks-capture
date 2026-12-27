# Box first-app cutover plan

**Conditional plan for review, not a go-live procedure.** It applies only if an
approved inspection finds that an app already on the `capture` Box holds a
Capture record or a work queue. Nobody has checked whether there is such an app.
Do not inspect, stop, back up, export, import or delete anything on the Box from
this draft.

## In short

- **Why it exists:** the owner chose to keep one hub (Y487 (a),
  [ADR-0041](../adr/0041-reservoir-is-a-second-box-app.md)). If the Box's first
  app holds Capture records or a queue, they move into Reservoir's serve before
  the hub goes live, so two serves never each hold part of the hub.
- **What moves:** Capture's people and requests, as one snapshot file with their
  numbers kept ([ADR-0008](../adr/0008-move-capture-with-a-snapshot.md)). Queue
  jobs can't be moved with their history, because the queue has no import: open
  jobs are opened again on Reservoir, and closed ones stay in the first app's
  backup.
- **What the owner approves:** each live step below on its own, relayed by the
  portfolio manager. Approval of this plan, a deploy or a rehearsal covers none
  of them.

## Words used here

- **First app:** the app, if any, already deployed on the `capture` Box, beside
  which Reservoir runs as its own app.
- **Source / destination:** the first app's serve, which records move out of,
  and Reservoir's serve, which they move into.
- **Write freeze:** every process and person that could change the source or the
  destination stopped from writing.
- **Authority:** which serve's copy is the one that accepts changes.
- **Re-export:** a second `export_snapshot`, taken from the destination after
  the import and compared with the frozen export from the source.

## When this plan applies

Run the approved inspection first, read-only, and record what the first app is,
which release it runs, where its data lives and what it holds. Then:

| The first app holds                        | What happens                                                                                     |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| No Capture record and no queue             | This plan does not apply. Reservoir is the one hub from the start (ADR-0041).                    |
| A Capture record, a queue or both          | Follow this plan before Reservoir goes live.                                                     |
| Records that overlap the Mac Desk's record | Stop. Which copy is the main record, and how two records merge, is a new decision for the owner. |
| Something that can't be identified         | Stop and report it. Do not guess what it is or move it.                                          |

ADR-0040 moves the Mac's Desk into the same serve. If both the Mac Desk and the
first app hold Capture records, one import would renumber or overlap the other,
so the order and the merge need the owner's decision before either move.

## Before asking to cut over

1. The Y488 controls in ADR-0041 hold: the first app's data directory is backed
   up, its restore is proven on a scratch copy, and both were approved and
   recorded. The deploy runbook (`docs/hub/deploy-runbook.md`) checks the same
   controls before any deploy.
2. Reservoir is deployed, checked with disposable data and not yet live: no Amp
   thread, Herdr or machine sends to it. Any made-up data from those checks was
   removed under its own approval, so its Capture holds no person or request and
   its queue no job.
3. Write the freeze list: every program, schedule, sender, Box thread and person
   that can write to the source, and how each is stopped and restarted. Include
   the Mac Desk's bridge sync if it writes to the first app.
4. Rehearse the whole move with made-up data on scratch copies: export, import,
   re-export, compare, and the queue steps below. Record what differs and why.
5. Agree the rollback rule below with the owner before the move, together with
   the move itself.

## Only after the owner approves the live cutover

1. Record the relayed approval, its target and scope.
2. **Drain claims before the freeze.** Stop the opener and every claimer from
   opening or claiming new jobs. Let each claim holder finish or close its job;
   these closes are the last writes to the source's queue. If a holder can't,
   the owner decides what happens to its job. Never move a live claim. Confirm
   that no job on the source is still claimed.
3. **Freeze.** Announce the freeze and stop every writer on the freeze list,
   including the claim holders from step 2. Confirm nothing is writing: no run
   in progress on the source, and no job claimed.
4. **Check the destination is empty.** Confirm that the destination's Capture
   holds no person and no request, and its queue no job, made-up or live. If it
   holds any, stop and report it: an import would give an imported request a new
   number (ADR-0008). Never delete anything to make room.
5. **Queue:** list every job on the source. For each open job, record its queue,
   key, opener and fields, then open it on the destination as the same opener
   login with the same key, so a repeated open returns the same job. Closed jobs
   are not moved; they stay in the source's backup.
6. **Capture:** take a final quiesced backup of the source's data directory,
   then run `export_snapshot` on the source to a new file in a private scratch
   folder. Record its SHA-256. Import it into the destination's Capture.
7. Re-export from the destination and compare the people and every request with
   the frozen export: numbers, status, specification hash, agreement and
   history. Every difference must be explained before going on.
8. Switch authority: make the source read-only or stop its writers for good,
   point every sender, Herdr and Amp at Reservoir's `wss://` address, and record
   the time. Keep the source's data and backup unchanged.
9. Delete the snapshot file once the comparison is recorded; it holds everyone's
   email and every request (ADR-0008).

## Rollback

Before authority switches (step 8), lift the freeze on the source: its records
never moved. Keep anything already copied to the destination set aside, unused,
until the owner decides what happens to it. After authority switches, the
destination may accept writes the source doesn't have. Never discard them:
freeze the destination, export it, and reconcile its new requests and steps into
the source under the owner's approval before giving authority back. Never delete
the Box, either app or its data as a rollback.

## Evidence to keep

The relay links and times, the inspection record, the freeze list and when each
writer stopped and restarted, the queue job lists before and after, the
snapshot's SHA-256, the comparison result, and the time authority switched. Keep
no snapshot, backup copy, token or credential in the evidence.

## Not covered

How to inspect the first app, the deploy itself, any Box start or cost, any
credential, and the Mac Desk's own cutover (the Desk cutover runbook,
`docs/hub/desk-cutover-runbook.md`). Each needs the owner's own approval.
