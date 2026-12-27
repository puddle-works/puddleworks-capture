# Box first-app cutover plan

**Conditional plan for review, not a go-live procedure.** It applies only if an
approved inspection finds that an app already on the `capture` Box holds a
Capture record or a work queue. Nobody has checked whether there is such an app.
The fresh-destination rule applies to every import into Reservoir, whether or
not the rest of this plan applies. Do not inspect, stop, back up, export, import
or delete anything on the Box from this draft.

The Y643 changes in this plan and the matching deployment and Desk runbooks must
be reviewed and landed together; neither draft is complete alone.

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
   thread, Herdr or machine sends to it. After the full Box tests, the
   separately approved dated set-aside and fresh setup in the deployment runbook
   have completed under Y643 (a). The fresh identity-bound release is reviewed
   and deployed, and no test has created or changed a person, request, cache row
   or job on the fresh hub. Retain evidence that its active Capture, cache and
   queue are empty and that the archive is unchanged. Each Box run, data move,
   fresh setup and deploy needs its own approval.
3. Write the freeze list: every program, schedule, sender, Box thread and person
   that can write to the source, and how each is stopped and restarted. Include
   the Mac Desk's bridge sync if it writes to the first app, and each grant on
   the source that lets a login open or claim a job, with how it is removed and
   put back. Also list every login and process that can write to the
   destination, such as the deploy's test identities, Box threads, the queue
   opener (loop-exchange) and any schedule, people using the Capture app and the
   Mac Desk's own cutover, with how each is kept from writing from live step 2
   until step 8. This plan's step 5 opens and step 6 import are the only changes
   to people, requests, cache rows or jobs allowed in that time; reviewed check
   outputs and logs are allowed as described below. Record which writers restart
   after step 8; the deploy's test identities don't. Keeping them all stopped,
   not only checking the queue again before step 5, means nothing can write to
   Capture or the queue between the emptiness check and the import, so a job
   opened in that time can't be mistaken for a moved one.
4. Rehearse the whole move with made-up data on scratch copies: export, import,
   re-export, compare, and the queue steps below. Record what differs and why.
5. Agree the rollback rule below with the owner before the move, together with
   the move itself.

## Only after the owner approves the live cutover

1. Record the relayed approval, its target and scope.
2. **Check the destination is empty,** before anything on the source changes.
   First stop every destination writer on the freeze list; they stay stopped
   until step 8, apart from this plan's steps 5 and 6 and the permitted check
   outputs and logs. Then confirm the expected fresh repository identity and
   that active Capture holds no person or request, the active cache no row, and
   the active queue no job, made-up or live. Use the data design's pinned,
   rehearsed metadata queries, counting drafts, gone rows and closed jobs.
   Record any permitted derived check outputs and logs; they are not people,
   requests, rows or jobs. The protected dated archive is not active data and is
   never cleared. If the check cannot be made, the identity differs, or any
   active record exists, keep destination writers stopped and report it before
   draining the source: an import could renumber requests (ADR-0008). Never
   delete anything to make room or repeat the fresh setup to clear real data.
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
   person or request with the same metadata queries as step 2, then import the
   snapshot into it.
7. Re-export from the destination and compare the people and every request with
   the frozen export: numbers, status, specification hash, agreement and
   history. Every difference must be explained before going on.
8. Switch authority: make the source read-only or stop its writers for good,
   point the approved senders and Herdr at Reservoir's `wss://` address, and
   record the time. Point Amp there only after every planned import and its
   separately approved operational login. Restart only the destination writers
   the freeze list records as restarting; the deploy's test identities stay
   stopped, so they never write made-up records into the live hub. Keep the
   source's data and backup unchanged.
9. Delete the snapshot file once the comparison is recorded; it holds everyone's
   email and every request (ADR-0008).

## The fresh destination (Y643 (a))

After the full Box tests, the owner chose to keep their data unchanged in a
dated folder inside the hub's storage, then set up fresh active storage before
any real record goes in. The [data design](second-app-data-design.md) and the
separately drafted deployment runbook describe the proposed set-aside, separate
approvals, fresh identity and checks. The retained folder stays on the Box and
in later backups; removing it needs its own decision. This choice does not
approve a deploy, Box run, fresh setup, credential or live move.

The rule applies to the Mac Desk's import too. Both plans check the active
Capture, cache and queue, not the protected test archive. A later import that
finds records already moved from the other source stops for the owner's decision
on order and merge; it must never reset or discard those records to make room.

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
