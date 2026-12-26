# Hub backup and restore rehearsal plan

**Proposal for review. It has not been run.** It runs in one Amp orb, never on
the owner's Mac, a Box or the live Desk, and uses only made-up data in a
scratch folder. It must never be pointed at live data.

## In short

- **What it proves:** that a copy of the whole hub (Capture, the request cache
  and the work queue), taken with nothing writing, can be restored somewhere
  empty and works exactly as before.
- **Who runs it:** an Amp thread in an orb, after the approvals listed under
  "Gates", reporting to the portfolio manager.
- **What a pass lets the owner decide:** whether this backup method is good
  enough to plan the live Desk and hub backups on. A pass approves nothing
  live by itself.

## Words used here

- **Hub:** the one shared server holding Capture, the request cache and the
  work queue.
- **Data root:** the folder holding everything the hub stores (`repo/`,
  `swamp-home/` and, if needed, `swamp-config/`).
- **Quiesced:** with every process that could write stopped.
- **Archive:** one file holding a copy of the data root.
- **Lease:** how long a claimed queue job stays reserved for its holder.
- **Scratch folder:** a private, throwaway folder deleted at the end.

## Gates

Each item needs the owner's approval relayed by the portfolio manager, on its
own:

1. Running the rehearsal at all, in one named orb.
2. The Swamp sign-in it needs (see "The sign-in"), and which credential it
   uses.
3. Any retry after a failure.

Downloads and bundling follow the owner's Y473 rule: none while a Swamp
credential is in the environment; they run only under `env -i` without one.

## The sign-in

The pinned Swamp version will not set up a repository or install packages
without a signed-in account, and serve may need a key too. So the rehearsal
cannot run with no credential at all. Which credential it uses is the owner's
choice:

- (a) a dedicated, short-lived Swamp credential made for this rehearsal and
  revoked at the end;
- (b) one of the existing kept keys, signed out at the end but not revoked.

Wherever the pinned Swamp version allows, keep the sign-in state in its own
scratch folder outside the data root, so it is not in the archive. Either way,
after the backup, scan the plain archive and all evidence for the credential's
value with a match-only check that counts matches without printing anything.
Any match fails the rehearsal; never edit the archive to hide one.

## Before running

1. Use the same pinned Swamp, Capture and agent-exchange versions as the
   reviewed release proposal, and the data layout in the second-app data
   proposal, `docs/hub/second-app-data-design.md`. Both proposals are under
   separate review and not yet on main. If either changes, update this plan
   first.
2. Find out from the pinned Swamp version, and write down, where it keeps
   every piece of state: the datastore and its format, the local vault key,
   the access rules, server tokens and sign-in records. Anything outside the
   data root must be listed with how it is restored.
3. Create one private scratch folder with `mktemp -d` under the run's private
   `TMPDIR`, readable only by its owner. Set the working folder, `HOME`, every
   `XDG_*` folder, `SWAMP_HOME` and Swamp's config folder under it, and run
   every command with an otherwise empty environment (`env -i`). Pick a free
   port other than Swamp's default, on loopback (`127.0.0.1`) only.
4. **Precheck.** Before the first Swamp command, check that each of those
   paths resolves inside the scratch folder, that the port is free and not the
   default, and that the machine is the named orb. Stop if any check fails.
5. Arrange cleanup on failure as well as success: if any step fails, the run
   still stops serve, signs out (and revokes under choice (a)), saves the
   evidence and deletes the scratch folder.
6. Use only made-up data: people with `example.com` addresses, requests
   written for the test, and synthetic machine names.

## Steps

1. **Build the source hub.** Set up the data root, start serve on the chosen
   loopback port, and record the data path serve reports
   (`swamp datastore status`). Add made-up data covering each case:
   - Capture: an agreed request with a known spec hash, and one still in
     discussion.
   - Cache: rows from two machines, a row later marked gone, and the same
     request sent from both machines so one row shows `movedTo`.
   - Queue: jobs that are open; claimed with a 1-day lease (used in step 8);
     claimed with a 1-minute lease that is expected to run out; reported
     blocked with a reason; closed as done; closed as failed; closed as
     cancelled; and a second open with the same key, which must return the
     first job.
2. **Record what is there.** Save Capture's `export_snapshot` to a new file in
   the scratch folder, the hub list, the queue list and `swamp datastore
   status`. These calls themselves write records (`export-latest`, the cache's
   `result-list`), so take the sorted list of every file under the data root,
   with SHA-256, size and permissions, **after** the last of them and before
   stopping serve.
3. **Stop all writers.** Stop serve and confirm no Swamp process still holds
   the datastore. A copy taken while serve can still write may catch a change
   halfway. Record the time writes stopped.
4. **Take the backup.** Archive the whole data root, keeping permissions. Only
   if the archiver exits successfully, record the plain archive's SHA-256,
   encrypt it with `gpg --symmetric --cipher-algo AES256` using a throwaway
   passphrase file in the scratch folder, and record the encrypted file's
   SHA-256. Keep a second encrypted copy in another scratch folder. If live
   backups later choose a different tool, rehearse that tool instead.
5. **Lose the original.** Move the data root aside within the scratch folder
   and remove all its permissions (`chmod 000`), so nothing can read it by
   mistake. Do not delete it yet.
6. **Restore.** Check the encrypted file's SHA-256, decrypt, check the plain
   archive's SHA-256, then unpack into a new, empty data root. Compare the file
   list, hashes and permissions with step 2; every difference must be on the
   expected list below. Do this once from the first copy into a new path, once
   from the second copy, and once into the original path (emptied for it), so
   a restore that only works somewhere new is caught.
7. **Check the restored hub.** Start serve from each restored root in turn and
   confirm the data path serve reports is the restored one. Export a second
   snapshot and compare people and requests with the first. Compare the hub
   list, including gone and `movedTo` rows, and the queue list job by job on
   their stored fields: state, holder, claim ID, lease end, liveness and
   outcome.
8. **Check it still works.** With the restored claim ID, renew and then close
   the 1-day-lease job. The same claim ID used by another made-up login must
   be refused, and a call with no token must be refused. The 1-minute job must
   now show as stale and be claimable again. Restart serve once more and
   confirm nothing changed.
9. **Check failures are caught.** Kill the archiver partway: no SHA-256 is
   recorded and the partial file is not used. Kill the unpack partway: the
   half-restored folder must not start. A truncated or altered archive must
   fail its SHA-256 check before anything is unpacked. Restoring into a folder
   that already holds data must stop, not merge or overwrite. A restore
   without the vault key, if Swamp keeps one, must fail clearly, and the plan
   must then say how that key is backed up.
10. **Clean up.** Stop serve, sign out (and revoke under choice (a)), confirm
    the match-only scan found nothing, then delete only the scratch folder
    this run created.

### Differences expected after a restore

- Snapshot and list times (`exportedAt` and similar).
- New run, output and log records written by the second export and lists.
- Queue jobs whose lease ran out during the rehearsal show as stale; their
  stored lease end must still match.

Anything else that differs fails the rehearsal until explained.

## Evidence to keep

Keep it in the orb's `.amp/in/orb-backup/backup-rehearsal-<date>/` folder, and
report a summary to the portfolio manager. Keep the versions used, the state
locations found, the precheck results, the file lists and hashes before and
after, all three restores' comparisons, each refusal in steps 8 and 9, the
match-only scan counts, and how long stopping, backing up and restoring took.
Keep no archive, key, passphrase or credential.

## What it does not cover

It does not back up the live Desk or a Box, choose where live backups are
stored, or decide how long they are kept. Each needs the owner's separate
approval through the portfolio manager. The draft Desk cutover runbook is under
review on another branch; the existing cutover procedure is
`box/docs/cutover.md` in puddleworks-desk, as
[ADR-0040](../adr/0040-amp-reaches-the-hub-on-the-capture-box.md) says. Amp's
`amp boxes cp` can copy a Box app's data directory, but using it on a live Box
is also a separate approval. A pass holds for these versions only; repeat the
rehearsal when the Swamp version or the data layout changes.
