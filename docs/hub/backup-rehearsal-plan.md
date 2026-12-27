# Hub backup and restore rehearsal plan

**Proposal for review. It has not been run.** It runs in one Amp orb, never on
the owner's Mac, a Box or the live Desk, and uses only made-up data in a scratch
folder. It must never be pointed at live data.

## In short

- **What it proves:** that a copy of the whole hub (Capture, the request cache
  and the work queue), taken with nothing writing, can be restored somewhere
  empty and works exactly as before. A later section does the same for a made-up
  copy of any app already on the Box.
- **Who runs it:** an Amp thread in an orb, after the approvals listed under
  "Gates", reporting to the portfolio manager.
- **What a pass lets the owner decide:** whether this backup method is good
  enough to plan the live Desk and hub backups on. A pass approves nothing live
  by itself.

## Words used here

- **Hub:** the one shared server holding Capture, the request cache and the work
  queue.
- **Data root:** the folder holding everything the hub stores (`repo/`,
  `swamp-home/` and, if needed, `swamp-config/`).
- **Quiesced:** with every process that could write stopped.
- **Archive:** one file holding a copy of the data root.
- **Lease:** how long a claimed queue job stays reserved for its holder.
- **Scratch folder:** a private, throwaway folder deleted at the end.
- **Serve:** `swamp serve`, the Swamp program that runs the hub as a server.
- **`export_snapshot`:** Capture's own export of its people and requests.
- **Leak check:** a scan that counts how often a credential appears in files,
  without printing what it finds.
- **Revoke / rotate:** make a credential stop working / replace it with a new
  one, so any leaked copy stops working.
- **Baseline:** the records taken in steps 2 and 3, which every restore is
  compared with.

## Gates

Each item needs the owner's approval relayed by the portfolio manager, on its
own:

1. Running the rehearsal at all, in one named orb.
2. Creating the short-lived Swamp credential it signs in with (see "The
   sign-in"). The owner chose the kind of credential; creating it is still a
   separate approval.
3. Any retry after a failure.
4. Any package install or other download while signed in. Approval to run the
   rehearsal does not cover it.
5. Running "The Box's first app" section, after the inspection it needs has been
   approved and recorded.

Downloads and bundling follow the owner's Y473 rule: none while a Swamp
credential is in the environment; they run only under `env -i` without one.

## The sign-in

The pinned Swamp version will not set up a repository without a signed-in
account, and serve may need a key too. So the rehearsal cannot run with no
credential at all.

**The owner chose a short-lived credential (BK-CRED (a), Y489, confirmed as Y543
(a)).** The rehearsal signs in with a dedicated Swamp credential made only for
it, and revokes it at the end, on success or failure. Any copy that leaked stops
working once it is revoked. Creating that credential needs its own approval
(gate 2). Not chosen: (b) one of the existing kept keys, signed out at the end
but not revoked, since a leaked copy of a kept key would keep working until the
owner rotated it.

**Installing.** Install every package before signing in, under `env -i` with no
Swamp credential in the environment. If the pinned Swamp version refuses to
install without a sign-in, stop: installing while signed in needs the owner's
own separate approval (gate 4). Without that approval the rehearsal does not
run; it never falls back to installing signed in.

**Keeping the sign-in out of the backup.** Keep the sign-in state in its own
scratch folder outside the data root. If the pinned Swamp version can only keep
it inside the data root, stop before signing in and report it.

**The leak check fails safely.** After the backup, unpack the plain archive into
a separate scratch folder and run the leak check on every unpacked file and
every evidence file, never on the compressed archive. It looks for the
credential's value, its base64, URL-encoded and JSON-escaped forms, and any
16-character run of it, and prints only counts. The scanner reads the credential
from a file in the sign-in scratch folder, readable only by its owner, or from
standard input, never from a command argument, which other processes on the
machine can see. The rehearsal fails unless the check exits successfully and
reports how many files it read, and that number is the one expected for that
scan: right after the hub's backup, the files in the list from step 3 of "Steps"
plus the evidence files so far; right after the first app's backup, the files in
the list from step 2 of "The Box's first app" plus the evidence files so far; at
cleanup, the evidence files alone. An error, a timeout, a short count or zero
files read counts as a match. Any match fails the rehearsal; never edit the
archive to hide one. A match or an incomplete check is reported to the portfolio
manager at once, and the credential is revoked at cleanup either way.

## Before running

1. Use the same pinned Swamp, Capture and agent-exchange versions as the
   reviewed release proposal, and the data layout in the second-app data
   proposal, `docs/hub/second-app-data-design.md`. Both proposals are under
   separate review and not yet on main. If either changes, update this plan
   first.
2. Find out from the pinned Swamp version, and write down, where it keeps every
   piece of state: the datastore and its format, the local vault key, the access
   rules, server tokens and sign-in records. Anything outside the data root must
   be listed with how it is restored.
3. Create every scratch folder the run needs (the main one, the sign-in folder,
   the leak check's unpack folder and the second backup copy's folder) with
   `mktemp -d` under the run's private `TMPDIR`, readable only by its owner, and
   record each path. Set the working folder, `HOME`, every `XDG_*` folder,
   `SWAMP_HOME` and Swamp's config folder under the main one, and run every
   command with an otherwise empty environment (`env -i`). Pick a free port
   other than Swamp's default, on loopback (`127.0.0.1`) only.
4. **Precheck.** Before the first Swamp command, check that each of those paths
   resolves inside the main scratch folder, that the port is free and not the
   default, that the machine is the named orb, and that the run is not running
   as root, which ignores file permissions. Stop if any check fails.
5. Arrange cleanup on failure as well as success: if any step fails, the run
   still stops serve, signs out, revokes the credential and checks that it no
   longer works, runs the leak check on the evidence, keeps only evidence that
   passed it, gives the run's own files their permissions back
   (`chmod -R u+rwx`, since "Lose the original" may have removed them), and
   deletes every recorded scratch folder and nothing else. Evidence that fails
   or misses the check is deleted with the scratch folders, and only the failure
   is reported.
6. Use only made-up data: people with `example.com` addresses, requests written
   for the test, and synthetic machine names.

## Steps

1. **Build the source hub.** Set up the data root, start serve on the chosen
   loopback port, and record the data path serve reports
   (`swamp datastore status`). Add made-up data covering each case:
   - Capture: an agreed request with a known spec hash, and one still in
     discussion.
   - Cache: rows from two machines, a row later marked gone, and the same
     request sent from both machines so one row shows `movedTo`.
   - Queue: jobs that are open; claimed with a 1-day lease (used in step 8);
     claimed with a 1-minute lease that is expected to run out; reported blocked
     with a reason; closed as done; closed as failed; closed as cancelled; and a
     second open with the same key, which must return the first job.
2. **Record what is there.** Save Capture's `export_snapshot` to a new file in
   the main scratch folder, the hub list, the queue list and
   `swamp datastore
   status`. These calls themselves write records
   (`export-latest`, the cache's `result-list`), so the file list waits until
   serve has stopped (step 3).
3. **Stop all writers.** Stop serve and confirm no Swamp process still holds the
   datastore. A copy taken while serve can still write may catch a change
   halfway. Record the time writes stopped. Only now take the sorted list of
   every file under the data root, with SHA-256, size and permissions, so it
   already includes any file serve wrote or removed while shutting down and
   matches what the backup copies.
4. **Take the backup.** Archive the whole data root, keeping permissions. Only
   if the archiver exits successfully, record the plain archive's SHA-256,
   encrypt it with a throwaway passphrase file in the main scratch folder:
   `gpg --batch --pinentry-mode loopback --passphrase-file FILE --symmetric
   --cipher-algo AES256`,
   and record the encrypted file's SHA-256. Keep a second encrypted copy in the
   second copy's scratch folder. If live backups later choose a different tool,
   rehearse that tool instead.
5. **Lose the original.** Move the data root aside within the main scratch
   folder and remove all its permissions (`chmod 000`), so nothing can read it
   by mistake. Do not delete it yet; cleanup gives the owner its permissions
   back (`chmod -R u+rwx`) before deleting it.
6. **Restore.** Check the encrypted file's SHA-256, decrypt it the same way
   (`--decrypt` in place of `--symmetric`), check the plain archive's SHA-256,
   then unpack into a new, empty data root. Compare the file list, hashes and
   permissions with the step 3 list; every difference must be on the expected
   list below. Do this once from the first copy into a new path, once from the
   second copy, and once into the original path (emptied for it), so a restore
   that only works somewhere new is caught.
7. **Check the restored hub.** Start serve from each restored root in turn and
   confirm the data path serve reports is the restored one. Export a second
   snapshot and compare people and requests with the first. Compare the hub
   list, including gone and `movedTo` rows, and the queue list job by job on
   their stored fields: state, holder, claim ID, lease end, liveness and
   outcome. Compare each restore with the baseline, not with an earlier restore,
   and start each from a fresh unpack, so one restore's own writes never reach
   the next comparison.
8. **Check it still works.** With the restored claim ID, renew and then close
   the 1-day-lease job. The same claim ID used by another made-up login must be
   refused, and a call with no token must be refused. The 1-minute job must now
   show as stale and be claimable again. Then save the hub list and the queue
   list, restart serve once more, and confirm both lists match what was saved,
   allowing only the expected differences below.
9. **Check failures are caught.** Kill the archiver partway: no SHA-256 is
   recorded and the partial file is not used. Kill the unpack partway: the
   half-restored folder must not start. A truncated or altered archive must fail
   its SHA-256 check before anything is unpacked. Restoring into a folder that
   already holds data must stop, not merge or overwrite. A restore without the
   vault key, if Swamp keeps one, must fail clearly, and the plan must then say
   how that key is backed up.
10. **Clean up.** Stop serve, sign out, revoke the credential and check that it
    no longer works, confirm the leak check passed as described above, give the
    moved original its permissions back (`chmod -R u+rwx`), then delete every
    scratch folder this run created and recorded, and nothing else.

### Differences expected after a restore

- Snapshot and list times (`exportedAt` and similar).
- New run, output and log records written by the second export and lists.
- Queue jobs whose lease ran out during the rehearsal show as stale; their
  stored lease end must still match.

Anything else that differs fails the rehearsal until explained.

## The Box's first app

The owner accepted the Box-thread risk only if any app already on the `capture`
Box is backed up, and a restore of it proven on a scratch copy, before any
Reservoir deploy or Reservoir thread on the Box (Y488 (a), ADR-0041). The live
backup and that restore test each need their own approval. This section
rehearses the method first, with made-up data, so the live steps follow a
procedure that has already worked.

Nobody has checked yet whether the Box has such an app; if it has none, this
section doesn't apply. It can't run until an approved, read-only inspection has
recorded what the first app is: its program and release, its data directory's
layout, any state it keeps outside that directory, and how it is stopped and
started. Until then, stop here.

1. **Mirror the layout, not the data.** In a new scratch folder, build a copy of
   the recorded layout filled with made-up content only. Copy folder and file
   names from the inspection record, never a file's content or a record's value
   from the live app. If the first app is a swamp serve with Capture or a queue,
   build it as in step 1 of "Steps"; otherwise create made-up files of the same
   kinds, sizes and permissions.
2. **Quiesce it the way the live app would be quiesced.** Stop the mirror's
   writer using the recorded stop method, confirm nothing writes, then take the
   sorted file list with SHA-256, size and permissions.
3. **Back up and restore it** with steps 4 to 6 of "Steps": the same archive,
   encryption and three restores, compared with that file list.
4. **Check it works.** For a swamp serve, use steps 7 and 8. For another
   program, start it from each restored copy and check it reads its made-up data
   back unchanged.
5. **Check failures are caught** with step 9, and clean up with step 10.

If the first app needs no Swamp sign-in, this section uses no credential. If it
does, it uses the short-lived credential under the same gates. A pass lets the
owner decide whether to approve the live backup and restore test of the first
app; it approves neither.

## Evidence to keep

Keep it in the orb's `.amp/in/orb-backup/backup-rehearsal-<date>/` folder, and
report a summary to the portfolio manager. Keep the versions used, the state
locations found, the precheck results, the file lists and hashes before and
after, all three restores' comparisons, each refusal in steps 8 and 9, the leak
check's file and match counts, and how long stopping, backing up and restoring
took. Only evidence that passed the leak check is kept. Keep no archive, key,
passphrase or credential.

## What it does not cover

It does not back up the live Desk, a Box or the Box's first app, inspect the
first app, choose where live backups are stored, or decide how long they are
kept. Each needs the owner's separate approval through the portfolio manager.
The draft Desk cutover runbook is under review on another branch; the existing
cutover procedure is `box/docs/cutover.md` in puddleworks-desk, as
[ADR-0040](../adr/0040-amp-reaches-the-hub-on-the-capture-box.md) says. Amp's
`amp boxes cp` can copy a Box app's data directory, but using it on a live Box
is also a separate approval. A pass holds for these versions only; repeat the
rehearsal when the Swamp version or the data layout changes.
