# Capture Desk cutover runbook

**Superseded. Do not use this runbook.** The owner chose Y662 (b): the Mac Desk
stays authoritative for its own requests and does not move to the Box.
[ADR-0042](../adr/0042-reservoir-copies-two-independent-captures.md) records the
replacement design. The text below is kept as the historical draft reviewed on
`puck/reservoir-y643-round4-combined` at `a7d7014`, not as a current plan.

**Draft for review, not a go-live procedure.** Moving the live Desk to the
shared Box needs the owner's separate approval and the owner at the Mac. The
existing Desk procedure was rehearsed with synthetic data for an empty private
app; it has not been proved for the public shared Reservoir hub. Do not import
or delete live data, change a pin or schedule, or start a Box from this draft.

## Approvals in plain language

A live backup copies the owner's real data; a server trial contacts a live
service; a cutover changes where the Desk writes. Each needs the owner's own
separate approval, relayed by the portfolio manager, before that action. A
deploy or rehearsal approval does not cover any of them. Record each relay's
link, target, scope and time; stop and ask the manager if one is missing.

After the move, the main Capture record is on the Box with the hub; the Mac
keeps a mirror. Dredge discovery and scoring remain on the Mac, while the
published route sends candidates to Box-side intake. There is no evidence that
this route has been installed or tried against the real server. See
[ADR-0040](../adr/0040-amp-reaches-the-hub-on-the-capture-box.md) and the Desk's
historical `box/docs/cutover.md` at commit `1e7d70a`.

The main record is the copy that accepts changes; the mirror is a read-only copy
for the Mac. A write freeze means stopping every process and person that can
change either copy. Rollback means returning authority to the Mac after a
failure; it cannot safely discard changes already accepted by the Box. A backup
is not a proven recovery until its restore has been tested.

## Words used here

- **Principal:** the login the hub sees for a call, such as `user:amp`.
- **Grants:** the hub's access rules: which principal may run which workflow or
  read which data.
- **Re-export:** a second `export_snapshot` taken from the Box after the import,
  compared with the frozen export from the Mac.
- **Bridge sync:** `capture-bridge sync`, the Desk's Mac-side bridge
  (`box/mac/capture-bridge` in puddleworks-desk). It refreshes the Mac's Desk
  mirror from the Box and forwards drafts and spec exports to the Box, so it
  writes to the Mac's Desk.
- **Rollback limit:** once the Box has accepted a change, returning to the Mac
  cannot simply drop it; it must be copied back or reconciled.

## Before asking to move the data

1. Prepare and independently review a combined hub release, policy and
   deployment plan. Resolve compatible Swamp and Capture versions and data
   formats without changing the Mac's pinned versions. Publication, deploy, the
   Amp login, any pin changes and this cutover all need separate approval.
2. Rehearse the whole migration and recovery on disposable data using the same
   versions and topology. Test an actual backup restore, not just an export, and
   verify the restored people, request IDs, numbers, history, roles, logins and
   agreed specifications. Record how to compare the Box re-export with the
   frozen source; matching counts alone does not prove equality.
3. Plan an encrypted, access-controlled backup of the live Desk and a second
   safe copy, their retention period, the restore owner and a tested restore
   method. Before creating, copying or restoring any live-data backup, obtain
   and record the manager's relay of the owner's separate approval for the exact
   action, source, destinations and scope. Snapshot files contain people's
   details. The old runbook assumes a Mac backup but does not show that it was
   verified or restored.
4. Inventory every writer and schedule, including the Desk serve, direct human
   and CLI writes, agents, reviews, stand-ins, the Mac-wide router and Dredge
   intake. Record the current versions, trigger schedules and recovery steps.
   Check the current destination and its data; never assume it is empty.
5. Review a rollback that preserves changes on **both** sides after any Box
   write. The old runbook's suggestion to empty the destination is not safe for
   a shared hub. Do not proceed until the owner accepts the write freeze,
   consistency checks, rollback point and treatment of later Box writes.
6. Agree how the mirror and Dredge route are enabled and how their failures are
   detected. Before any real-server trial, obtain and record the manager's relay
   of the owner's separate approval for its exact server, test data and actions.
   Plan to stop Mac intake before enabling Box intake, but make no live changes
   until those actions are separately approved. The approved trial must confirm
   the sender principal, grants and returned run status. Do not claim those
   checks have already passed.
7. On the Mac's Capture Desk, before any cutover, read back the existing
   agreement of the queue specification: request
   `44e19b0f-c032-454e-818b-b9902c14860e`, version `2`, which the Desk records
   as agreed on 26 December 2026 at 12:31:35Z. Its stored `specHash` must be
   `3c2f000e5585b824912c253904b772faa406201f4a7cbe9bbc259fec5c694ff8`, the
   SHA-256 of the specification content in Capture's canonical JSON, without the
   exported version and agreement. Also check that the agreement was made as the
   outcome owner and that version 2 is the latest agreed version. Record the
   request ID, version, full hash, who agreed, the agreement time and the
   read-back evidence. The owner has confirmed that this agreement stands (Y458,
   "keep"); record the manager's relay of that answer. Stop if the agreement is
   missing or differs, was not made as the owner, or a later version exists,
   even if a package is already published. A changed specification needs its own
   review and agreement before the expected hash can change.
8. Complete the separately approved deployment and its readiness, persistence,
   authorized and denied synthetic checks in the deployment runbook. Record
   their evidence, including the installed policy identity and proof the hub
   loaded it. Under Y643 (a), after the full Box tests and before any real
   records enter, complete the separately approved dated set-aside and fresh
   setup in the deployment runbook. Verify the active hub is the exact reviewed,
   approved fresh-identity release and target, its active Capture, cache and
   queue are empty, and the retained test archive is unchanged. Use the data
   design's pinned, rehearsed metadata queries for every status; record any
   permitted derived check outputs and logs, but create or change no person,
   request, cache row or job. A proposed deployment is not sufficient. The setup
   cannot be repeated after a real import to make the destination empty.

## Only after the owner approves the live cutover

1. Record the manager's relay of the owner's separate approval for the exact
   live cutover and scope. With the owner at the Mac, reconfirm the precise
   reviewed versions, Box, access policy, current cost and recovery owner. Stop
   if anything changed since the rehearsal or if the owner is unavailable.
   Confirm the separate approved backup is current and recoverable, the approved
   queue specification remains agreed, and the approved hub is deployed and
   ready before freezing writers. Stop if a deployment could start a stopped Box
   automatically until the owner separately approves that start through the
   manager.
2. Pause **all** identified writers on the Mac and hub, wait for in-flight
   operations to finish, and record the freeze time. A viewer may remain open
   only if confirmed read-only. Do not rely on stopping Desk serve alone: the
   router and other processes may still write. Confirm the expected fresh
   repository identity and that active Capture holds no person or request, the
   active cache no row and the active queue no job, made-up or live, as the
   first-app plan's live step 2 does. Use the data design's pinned, rehearsed
   metadata queries, counting drafts, gone rows and closed jobs. Record any
   permitted derived check outputs and logs; do not create or change a person,
   request, cache row or job. The protected dated archive is not active data and
   is never cleared. If a check cannot be made or completed, the identity
   differs or any active record exists, keep the writers frozen and report it
   before exporting. Records already moved from a first app need the owner's
   decision on order and merge. Never delete anything or repeat the fresh setup
   to make room.
3. Export the frozen Desk using Capture's `export_snapshot` method to a
   protected file. Record its actual counts and verification data; historical
   counts are not a target. Copy it through the approved protected path to the
   intended deployment and import using the rehearsed, version-matched method.
   Do not print, commit or expose the snapshot.
4. Before switching authority, compare the import report with the frozen export:
   people and requests added match, skipped and renumbered counts and dropped
   logins are zero. Re-export from the Box and compare the full records using
   the reviewed comparison; verify roles and agreement history. A bridge sync
   can write to the Desk, so run it only as an approved cutover step and stop on
   a mismatch.
5. Switch the approved mirror and schedules in the rehearsed order. Keep the old
   intake stopped before enabling Box intake. Perform an independently approved,
   owner-directed acceptance check on real work, or a check proven not to create
   or change a person, request, cache row or job. Confirm the expected mirror
   and intake results, then resume the agreed writers. Do not assume a real test
   reply or a pin change is covered by a different approval.
6. Record the authority switch and retain the agreed backup. Remove temporary
   transfer copies only under the approved retention plan after verification;
   never delete the source or empty the shared hub to make a retry easier. If
   any step fails, keep writers frozen and follow the rehearsed rollback. Once
   the Box has accepted writes, preserve them for reconciliation before
   switching back; do not silently discard them.

The last report described the existing Box as `b1.tiny`. Its published rate is
$0.60 per running day or $18 per 30 days continuously; the Box must stay on
while the Desk depends on it. Check the current payer and schedule against
[Amp Box pricing](https://ampcode.com/docs/boxes#sizes-and-pricing), and get
separate approval before starting it or changing that schedule.
