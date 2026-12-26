# Hub backup and restore rehearsal plan

**Proposal for review. It runs only on scratch copies made from synthetic
data, never on the live Desk, a Box or any real person's details.** It has not
been run. Running it needs Swamp signed in, so it waits for the owner's
separate approval of a signed-in run, relayed by the portfolio manager, and
for the current hold on downloads and bundling to be lifted.

## What it must prove

A backup is only useful if it can be restored. The rehearsal must show that a
copy of a hub's whole data directory, taken while nothing writes to it, can be
restored to an empty place and brings back three things unchanged:

- Capture's people and requests, with their numbers, history, logins and
  agreed specification hashes.
- The read-only request cache that the machines send to the hub.
- The agent-exchange queue: every job, its state, holder, claim, lease end and
  last liveness report, so a restored claim still works and a stale claim is
  still refused.

Capture's `export_snapshot` alone is not enough. It copies only Capture, not
the cache, the queue, the access rules or Swamp's own records, so it is used
here as a cross-check, not as the backup.

## Before running

1. Use the same pinned Swamp, Capture and agent-exchange versions as the
   reviewed release proposal, and the data layout in the second-app data
   proposal, `docs/hub/second-app-data-design.md` (`repo/`, `swamp-home/` and,
   if needed, `swamp-config/` under one data root). Both proposals are under
   separate review and not yet on main. If either changes, update this plan
   before running it.
2. Find out from the pinned Swamp version, and write down, where it keeps
   every piece of state: the datastore and its format, the local vault key,
   the access rules, server tokens and sign-in records. Anything outside the
   data root must be listed with how it is restored. Do not assume the three
   folders hold everything.
3. Create one private scratch root with `mktemp -d` under the run's private
   `TMPDIR`, readable only by its owner. Every file the rehearsal writes goes
   under it. Run every command with a cleared environment, so no real
   credential is present.
4. Use only made-up data: people with `example.com` addresses, requests
   written for the test, and synthetic machine names. Never copy anything from
   the Desk or a Box into the scratch root.

## Steps

1. **Build the source hub.** Initialize the data root, start swamp serve on
   loopback only, and add synthetic data covering each case: an agreed
   request with a known spec hash, a request still in discussion, cache
   records from two machines, and queue jobs that are open, claimed with a
   lease, reported blocked with a reason, closed as done and closed as
   cancelled.
2. **Record what is there.** Save Capture's `export_snapshot` to a new file
   in the scratch root, the hub list, the queue list, `swamp datastore
   status`, and a sorted list of every file under the data root with its
   SHA-256, size and permissions.
3. **Stop all writers.** Stop serve and confirm no Swamp process still holds
   the datastore. A copy taken while serve can still write may catch a change
   halfway, and Swamp's v3 datastore allows only one writing process at a
   time. Record the time writes stopped.
4. **Take the backup.** Archive the whole data root, keeping permissions, and
   record the archive's SHA-256. Encrypt it with the method chosen for live
   backups, using a throwaway key made in the scratch root, and keep a second
   copy in another scratch folder.
5. **Lose the original.** Move the data root aside within the scratch root,
   so the restore cannot read from it by mistake. Do not delete it yet.
6. **Restore.** Check the archive's SHA-256 before using it, then decrypt and
   unpack it into a new, empty data root. Compare the file list, hashes and
   permissions with step 2; every difference must be explained.
7. **Check the restored hub.** Start serve on loopback from the restored root.
   Export a second snapshot and compare people and requests with the first,
   ignoring only the export time. Compare the hub list and the queue list job
   by job on their stored fields: state, holder, claim id, lease end and
   liveness. A lease that ran out during the rehearsal is expected to show as
   stale; its stored lease end must still match.
8. **Check it still works.** With the restored claim id, renew and then close
   the claimed job. The same claim id used by another synthetic login must
   still be refused, and a call with no token must still be refused. Restart
   serve once more and confirm nothing changed.
9. **Check failures are caught.** A truncated or altered archive must fail its
   SHA-256 check before anything is unpacked. Restoring into a folder that
   already holds data must stop, not merge or overwrite. A restore without the
   vault key, if Swamp keeps one, must fail clearly, and the plan must say how
   that key is backed up.
10. **Clean up.** Delete only the scratch root this run created, after its
    evidence is saved.

## Evidence to keep

Keep the versions used, the state locations found in step 2 of "Before
running", the file lists and hashes before and after, both snapshot
comparisons, the queue and hub comparisons, each refusal in steps 8 and 9, and
how long stopping, backing up and restoring took. The evidence contains no
real data, but check it for tokens or keys before keeping it anywhere.

## What it does not cover

It does not back up the live Desk or a Box, choose where live backups are
stored, or decide how long they are kept. Each of those needs the owner's
separate approval through the portfolio manager, as the draft Desk cutover
runbook, `docs/hub/desk-cutover-runbook.md`, says. Amp's `amp boxes cp` can
copy a Box app's data directory, but using it on a live Box is also a separate
approval. A passing rehearsal shows the method works for these versions; it
must be repeated when the Swamp version or the data layout changes.
