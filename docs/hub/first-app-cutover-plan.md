# Box first-app cutover plan

**Conditional plan for review, not a go-live procedure.** It applies only if an
approved inspection finds that an app already on the `capture` Box holds a
Capture record or a work queue. Nobody has checked whether there is such an app.
Its open question for the owner is the exception: it applies to every import
into Reservoir, whether or not the rest of this plan applies. Do not inspect,
stop, back up, export, import or delete anything on the Box from this draft.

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
   thread, Herdr or machine sends to it. Its Capture must hold no person or
   request, and its queue no job. The deploy's writing checks, if they run on
   Reservoir, leave made-up records there, and neither Capture nor the queue can
   delete a record, so how Reservoir gets back to that empty state is an open
   question for the owner (see "Open question for the owner"). This plan can't
   run until it is answered.
3. Write the freeze list: every program, schedule, sender, Box thread and person
   that can write to the source, and how each is stopped and restarted. Include
   the Mac Desk's bridge sync if it writes to the first app, and each grant on
   the source that lets a login open or claim a job, with how it is removed and
   put back. Also list every login and process that can write to the
   destination, such as the deploy's test identities, Box threads, the queue
   opener (loop-exchange) and any schedule, people using the Capture app and the
   Mac Desk's own cutover, with how each is kept from writing from live step 2
   until step 8. This plan's own writes are the only ones allowed in that time:
   step 5's opens and step 6's import. Record which writers restart after step
   8; the deploy's test identities don't. Keeping them all stopped, not only
   checking the queue again before step 5, means nothing can write to Capture or
   the queue between the emptiness check and the import, so a job opened in that
   time can't be mistaken for a moved one.
4. Rehearse the whole move with made-up data on scratch copies: export, import,
   re-export, compare, and the queue steps below. Record what differs and why.
5. Agree the rollback rule below with the owner before the move, together with
   the move itself.

## Only after the owner approves the live cutover

1. Record the relayed approval, its target and scope.
2. **Check the destination is empty,** before anything on the source changes.
   First stop every destination writer on the freeze list; they stay stopped
   until step 8, and only this plan's steps 5 and 6 write meanwhile. Then
   confirm that the destination's Capture holds no person and no request, and
   its queue no job, made-up or live. If it holds any, stop and report it: an
   import would give an imported request a new number (ADR-0008). Nothing on the
   source has been drained or frozen yet, so the only undo is to let the
   destination writers write again. Never delete anything to make room.
3. **Drain claims before the freeze.** Remove the grants on the source that let
   any login open or claim a job, as recorded in the freeze list, so no new job
   can be opened or claimed; a login that holds a claim keeps the grants to
   renew and close it. Where the source has no such grants, stop those processes
   instead. Let each claim holder finish or close its job; these closes are the
   last writes to the source's queue. If a holder can't, the owner decides what
   happens to its job. Never move a live claim, and never close or cancel a
   claim for its holder. Confirm that no job on the source is still claimed.
4. **Freeze.** Announce the freeze and stop every writer on the freeze list,
   including the claim holders from step 3. Confirm nothing is writing: no run
   in progress on the source, and no job claimed. If a job is still claimed, go
   back to step 3 for that job: let its holder close it, or, if the holder has
   gone, wait until its lease runs out, after which the job lists as open again
   and no login can claim it. If neither happens in the time agreed with the
   owner, stop and ask the owner.
5. **Queue:** list every job on the source. For each open job, record its queue,
   key, opener and fields, then open it on the destination as the same opener
   login with the same key, so a repeated open returns the same job. Closed jobs
   are not moved; they stay in the source's backup.
6. **Capture:** take a final quiesced backup of the source's data directory,
   then run `export_snapshot` on the source to a new file in a private scratch
   folder. Record its SHA-256. Confirm the destination's Capture still holds no
   person or request, then import the snapshot into it.
7. Re-export from the destination and compare the people and every request with
   the frozen export: numbers, status, specification hash, agreement and
   history. Every difference must be explained before going on.
8. Switch authority: make the source read-only or stop its writers for good,
   point every sender, Herdr and Amp at Reservoir's `wss://` address, and record
   the time. Restart only the destination writers the freeze list records as
   restarting; the deploy's test identities stay stopped, so they never write
   made-up records into the live hub. Keep the source's data and backup
   unchanged.
9. Delete the snapshot file once the comparison is recorded; it holds everyone's
   email and every request (ADR-0008).

## Open question for the owner

**How does Reservoir's Capture and queue become empty before a cutover?** The
deploy runbook's writing checks, if they run on Reservoir, leave made-up people,
requests, cache rows and queue jobs there. Capture has no step that deletes a
person or a request, and the queue keeps closed jobs, so nothing reviewed
removes them. This cutover needs an empty destination (live step 2).

The question applies to any import into Reservoir, not only this plan's. The Mac
Desk's cutover always imports into the same hub, and its runbook requires the
deploy checks (prerequisite 8) and an import with zero renumbered requests,
which made-up requests holding the low numbers would break. So it must be
answered even when this plan doesn't apply, and before the deploy runbook's step
3 runs any check that writes. If those checks run first, option (b) is no longer
possible: it is ruled out by default, not by the owner. This plan does not
choose:

- (a) **Recreate Reservoir's data directory empty.** Stop the app, set its
  current data aside unchanged, run the one-time setup on empty folders, and
  deploy a new reviewed release that carries the new repository identity (see
  the second-app data design). What is set aside: the `repo/`, `swamp-home/` and
  any `swamp-config/` folders, moved into one new folder, `set-aside-<date>/`,
  inside Reservoir's own data directory, which is the only place a Reservoir
  thread may work (Y488 (a)). It is safe only while Reservoir holds nothing but
  made-up records: after any live import, such as the Desk's, it would set live
  data aside, which the Desk runbook rules out. The new directory has no writing
  checks run on it, because they would fill it again (deploy runbook step 3).
  Cost: one more release, review and deploy approval, and the app is down
  meanwhile. The one-time setup needs its own relayed approval. It also needs a
  reviewed change to the second-app data design's setup and start rules, which
  refuse a non-empty directory and an unexpected repository, so that both accept
  the set-aside folder by checking only the folders setup creates; (a) can't run
  until that change is approved. The set-aside copy is also in every later
  backup of the data directory. It is kept; removing it later is its own
  decision and can't be undone.
- (b) **Keep made-up data off Reservoir.** Run the checks that write (cache,
  queue and Capture steps) only on a disposable copy of the same release in an
  orb, and on Reservoir only checks that write nothing, such as sign-in,
  refusals and lists. Cost: the deployed hub's writing paths aren't proven on
  the Box before the cutover. The deploy runbook's step 3 and the Desk runbook's
  prerequisite 8 both change. It is possible only if the owner answers before
  the deploy's writing checks run.
- (c) **Import into a destination that holds made-up records.** Cost: imported
  requests whose numbers are taken get new numbers (ADR-0008), the re-export no
  longer matches the source by number, and made-up people and requests stay
  beside live ones. Live steps 2, 6 and 7 here stop on any record, and so do the
  Desk cutover runbook's live step 2 (an empty hub) and live step 4 (zero
  renumbered), so all of them would have to be rewritten to allow the recorded
  made-up records, and reviewed again, before either cutover could run.

## Rollback

Before authority switches (step 8), the source's records never moved: lift the
source's freeze and put back the grants removed in step 3, as the freeze list
records. If nothing was copied to the destination, lift its freeze too. If
anything was copied (step 5 or later), keep the destination's writers stopped,
and the copies unused, until the owner decides what happens to them; otherwise a
copied job could be claimed on both sides, or the Desk could import beside the
copies. After authority switches, the destination may accept writes the source
doesn't have. Never discard them: freeze the destination, export it, and
reconcile its new requests and steps into the source under the owner's approval
before giving authority back. Never delete the Box, either app or its data as a
rollback.

## Evidence to keep

The relay links and times, the inspection record, the freeze list and when each
writer stopped and restarted, the queue job lists before and after, the
snapshot's SHA-256, the comparison result, and the time authority switched. Keep
no snapshot, backup copy, token or credential in the evidence.

## Not covered

How to inspect the first app, the deploy itself, any Box start or cost, any
credential, and the Mac Desk's own cutover (the Desk cutover runbook,
`docs/hub/desk-cutover-runbook.md`). Each needs the owner's own approval.
