# Reservoir hub deployment runbook

**Draft for review. Do not deploy from this document yet.** The combined Box
release, its exact versions and its production access policy are not prepared or
tested. The owner must separately approve the deploy, any Box start or
additional cost, credentials, publication and the Desk data move.

The Y643 revisions to these runbooks and the separately drafted data design and
first-app plan must be reviewed and landed together; neither draft is complete
alone.

## Approvals in plain language

The owner must separately approve making the server reachable from the public
internet, deploying the exact release, and starting the Box or allowing a
deployment to start it automatically. A deployment approval does not cover those
other actions. The portfolio manager must relay each approval before the
corresponding action; record the relay link, approved target, scope and time. If
any approval or its target is unclear, stop and ask the manager.

The intended destination is the owner's existing `capture` Box: one public swamp
serve holds the Capture requests behavior, Reservoir's read-only cache and
agent-exchange's separate queue. Amp and Herdr reach it over `wss://`. Each Amp
thread renews its own 60-minute lease between steps; no Box watcher detects
blocked threads. Until the hub is live, Building is the interim shared signal,
not an atomic lock. See
[ADR-0040](../adr/0040-amp-reaches-the-hub-on-the-capture-box.md).

## Words used here

- **Principal:** the login the hub sees for a call, such as `user:amp`.
- **Grants:** the hub's access rules: which principal may run which workflow or
  read which data.
- **Orb:** an Amp sandbox machine where a thread does its work; releases are
  built and deployed from one.
- **Repository identity:** the repository's `repoId` in `.swamp.yaml`. An
  identity-bound release starts only the repository with its recorded identity.
- **Set-aside:** the dated folder holding the retained test storage.
- **No-replace rename:** a move on the same filesystem that fails rather than
  replacing an existing file or folder.
- **Writer history:** the recorded test actions and processes that could have
  changed the hub's data.

## Before asking to deploy

1. Produce and independently review a reproducible Box release that puts all
   three behaviors and their workflows in the **same** serve repository. Pin the
   Swamp binary with its checksum and the exact Capture and agent-exchange
   package versions or reviewed source commits. Record whether each package is
   published; publication needs its own approval. A local test copied source
   commits, so it does not prove a published Capture version includes the hub.
2. Build and test that release with disposable data. Verify startup, restart and
   persistence, all required workflow definitions, a successful authorized run
   and a specific authentication refusal. Exercise cache, queue and Capture
   together. The previous Box test used a different, throwaway app; it did not
   test this combined release.
3. Review the complete authorization policy before the app is public. Combine
   [the cache example](grants-hub.yaml) with agent-exchange's
   `docs/hub/grants-queue.yaml` and the Capture app's own grants; neither
   example alone is a complete policy. Give each principal only its necessary
   workflows and result data. Do not grant non-admins direct `run` on the cache,
   queue or Capture behavior: that would let them supply another actor. Verify
   that `user:amp` cannot agree as the owner.
4. Specify how the release stores its repository, Swamp home and config in
   `AMP_DEPLOYMENT_DATA_DIRECTORY`, how it backs them up, and how a restore is
   tested. The Box's persistent directory survives redeploys, not deletion. The
   owner chose the target (ADR-0041): Reservoir runs as its own app on the
   `capture` Box, with its own data directory, and stays the one hub. First find
   out whether an app is already deployed on the Box and, if so, record it, its
   data and its release; checking needs its own approval. If such an app holds a
   Capture record or a queue, deploy Reservoir but don't make it live (no
   sender, Herdr or Amp thread pointed at it) until they have moved into
   Reservoir's serve under their own reviewed cutover plan
   (`docs/hub/first-app-cutover-plan.md`), with its own backup, writer freeze
   and approval (Y487 (a)). Two serves never each hold part of the hub.
5. Check the current Box size, payer, schedule and projected cost with the
   owner. The last report named a `b1.tiny`; the published rate is $0.60 per
   running day, or $18 per 30 days continuously. Adding an app to an already
   running Box does not itself add a second Box charge. The actual future payer
   is not settled by the observed included-hour usage; check it rather than
   assuming. See
   [Amp Box pricing](https://ampcode.com/docs/boxes#sizes-and-pricing).
6. A Box app's address is public by default. Write a containment step for a
   failed or unverified deployment: make the app private or stop the app (only
   this app, not the whole Box, which would stop every other app on it), who
   does it, and how to check from outside that the address answers only with
   Amp's sign-in page or not at all. Get the owner's approval of that step,
   relayed by the manager, together with the deploy.
7. If the release changes the Swamp version, plan a quiesced backup of the app's
   data directory, taken just before the deploy under its own approval, so a
   failed deploy can be undone without running an older Swamp on data a newer
   one has changed.
8. A thread on the Box runs with sudo and could read or delete any other app's
   files. The owner accepted that risk only with these controls (Y488 (a)), so
   check each before any Reservoir deploy, and before any Reservoir thread runs
   on the Box, and stop if one is missing:
   - if an app is already on the Box, its data directory is backed up and a
     restore of it is proven on a scratch copy, each under its own relayed
     approval;
   - every Reservoir thread works only inside Reservoir's own data directory, an
     instruction to the thread, not an enforced limit;
   - the hub's port is restricted by its own access policy (item 3), not by app
     separation;
   - no service without sign-in runs on the shared Box.
9. Implement and review the dated test-storage and fresh-setup contract in the
   separately drafted data design. Rehearse its move, interruption, archive
   protection, identity and recovery checks with disposable data. Prove the
   pinned release's metadata queries find every person, request, cache row and
   job without changing those records, and record any derived check outputs and
   logs. The owner chose Y643 (a), but each Box run, archive move, fresh setup
   and deploy still needs its own relayed approval; a review or rehearsal
   approves none of them.

## Only after separate approvals are relayed

For the disposable Box app rehearsal in the data design's live-steps list, use
these steps for its exact reviewed release and target, with its own approved
containment and Y488 controls. In step 1, record approval for a private app
instead of public exposure; the rehearsal must remain private from creation, or
it does not deploy. Verify privacy from outside and contain it if privacy or
policy cannot be verified. In step 3, perform only the separately approved
checks on disposable data and do not enter the test-storage sequence below for
this disposable app. Its reviewed, separately approved cleanup is described in
the data design; deletion is never an undo for a failed deploy.

1. Record the manager's relay of the owner's separate approvals for the exact
   reviewed release and deployment target, and for public exposure at the
   specified `wss://` address. Confirm the rollback plan. If the Box is stopped
   or the deployment could start it automatically because of its schedule, stop
   until the manager relays the owner's separate approval for that start and its
   cost. Record the relayed approval of the containment step from item 6 above,
   of the pre-change backup from item 7 when the Swamp version changes, and of
   any existing app's backup and restore test from item 8. Do not create another
   Box, change its schedule, publish packages, create credentials or move data
   under a deploy approval.
2. Install only separately approved deployment secrets without printing them.
   Deploy the approved pushed release from a Linux x64 orb to the existing Box
   using its reviewed Box configuration. If the target differs from any
   approval, stop and ask rather than proceeding.
3. On the test deployment, after separate approval for the exact Box run and
   test identities, check the deployed commit, readiness and persistence and
   complete the full synthetic checks, including authorized and denied remote
   calls, the cache, queue and 60-minute heartbeat. Complete a human device
   sign-in if required, with separate approval for any credential. Keep every
   real record and live job out. On the later fresh-identity deployment, run
   only the rehearsed checks specified below: they may save their recorded
   derived outputs and logs, but must not create or change a person, request,
   cache row or job. Verify that the running hub loaded the approved policy, not
   just that the policy file was prepared. If the installed policy or its loaded
   identity cannot be verified, stop and immediately carry out the approved
   containment step, as for a failure. After the test deployment, follow the
   separately approved test-storage steps below before any real import; do not
   repeat the set-aside after the fresh-identity deployment. Do not claim live
   Desk cutover from these checks.
4. On failure, stop further rollout and preserve logs without secrets. For the
   fresh-identity deployment, never redeploy the test release: immediately carry
   out the approved containment step for this app, keep writers stopped, and ask
   the manager for an approved recovery. For another existing app, first obtain
   the owner's separate approval, relayed by the manager, for a recovery
   deployment of the identified previous release. If the failed release changed
   the Swamp version, never start the previous release on the data the newer
   Swamp has touched: stop the app, set its current data aside in a distinct
   `rollback-<date>/` at the data root, restore the quiesced backup taken before
   the deploy, then redeploy the previous release. Create the rollback folder
   and restore as the administrative identity named in the separate recovery
   approval. Keep the rollback data for reconciliation; do not drop writes made
   after the backup. For a first deployment there is no previous release:
   immediately carry out the containment step approved with the deploy, check
   from outside that the address answers only with Amp's sign-in page or not at
   all, and ask the manager for an approved recovery plan. Never delete the Box
   or its data as a shortcut.

## Set aside tests and set up fresh storage

**Draft only.** Nothing here authorizes a Box run, stopping an app, moving its
data, fresh setup, a deploy, a credential or an import. Record each separate
owner approval, relayed by the manager, with its exact target and scope before
the corresponding action. The implementation and scratch rehearsal in the data
design must pass review first. All steps stop on an unexpected result.

1. Without accessing the Box, record the full test results, test release and
   repository identity from existing records. List every known writer, including
   processes, schedules, threads, identities and senders, and how each is
   stopped. Prove from the controlled test setup and writer history that no real
   record or live job entered this hub; if this or the writer list cannot be
   established, stop and ask the manager. Record the reviewed same-filesystem
   move and recovery procedure.
2. Obtain separate relayed approvals for the exact Box run, read-only
   inspection, stopping this app and other writers, and revocation and refusal
   checks for each test credential and identity. Freeze the listed external
   writers and wait for in-flight writes to finish. Under the approved scope,
   keep only the tightly controlled test server running long enough to revoke
   the test credentials and identities and verify each is refused by that
   running server. A stopped server is not evidence of an authentication
   refusal. Stop and request an approved recovery if revocation or refusal
   cannot be verified. Then stop the test server and confirm that all writers
   are quiescent. Never stop another app or the Box under this approval.
3. Under the separately approved inspection, inventory every active repository,
   runtime home, config, vault and other state path, including hidden files and
   metadata. Protect the inventory without exposing secrets. Stop if a path or
   link escapes the app's data directory or any required state is unaccounted
   for. Any backup needs its own separate relayed approval. Keep writers stopped
   throughout the move, fresh setup and identity-bound deployment, except for
   the explicitly approved checks below.
4. Before the privileged Box change or the move, confirm the separately approved
   disposable Box app rehearsal has proved the data-root ownership and archive
   protection survive deploys and restarts, as specified under "Rehearse on a
   disposable Box app" in the data design's live steps. Stop if it has not.
   Obtain the owner's separate approval, relayed by the manager, to create the
   administrative OS identity and use sudo to change the data-root owner; record
   the original owner and mode and the reviewed undo as specified in the data
   design. Under that approval, make those changes. After the separate approval
   to move the test state, create a new dated `set-aside-<date>/` inside this
   app's own data directory, owned by that administrative identity with mode
   `0700`, then move each inventoried active path into it by the reviewed
   same-filesystem, no-replace renames. Never overwrite an existing folder, copy
   as a fallback or delete a path. Compare the complete protected inventory
   after the move, accounting only for the expected location and rename metadata
   changes in the data design. If any rename or comparison fails, leave both
   moved and unmoved parts in place, keep writers stopped and request an
   approved recovery; do not start either copy.
5. Before fresh setup, confirm the separately approved disposable Box app
   rehearsal passed; otherwise stop. After separate fresh-setup approval, use
   the reviewed setup with the verified archive still in place. Stop on an
   unknown entry, an active path, an incomplete archive or a path escaping the
   root. Verify that the new active repository has a different identity from the
   archived test repository and the archive remains unchanged. Confirm the
   reviewed controls are in place and the scratch rehearsal proved the active
   app cannot read archive secrets or modify it. If those conditions cannot be
   enforced, do not start the app.
6. Any fresh vault, login, token or other credential needs its own separate
   approval before creation; never copy a credential from the archive. Put the
   new repository identity in a newly reviewed release and deploy it through
   steps 1–4 under "Only after separate approvals are relayed", including the
   approved containment and policy checks. Start only that identity-bound
   release under the approved Box-run scope; never fall back to the archived
   identity. On failure, carry out the approved containment step, keep writers
   stopped and ask the manager for an approved recovery. Recheck the archive
   against its inventory and prove the active Capture, cache and queue are empty
   using the data design's pinned, rehearsed metadata queries, including all
   statuses. Record permitted derived check outputs and logs; do not create or
   change a person, request, cache row or job. Stop on any mismatch, incomplete
   check or unaccounted record. Do not point Amp, Herdr, a sender or other
   writer at it. Operational Amp login follows every planned import, including
   the Desk and any applicable first app, and its own approvals.
7. Keep the dated test copy protected on the Box and in backups. Removing it
   needs the owner's separate decision. Record the approvals, both identities,
   archive location, inventory comparison, test evidence and reviewed release,
   without storing secrets or record contents in the evidence.

## What can be undone

- **A deploy:** a failed fresh-identity deployment is contained, not rolled back
  to the test release; keep writers stopped and ask for an approved recovery.
  Otherwise, redeploy the previous release under its own approval; the Box keeps
  the live release and the two before it. If the deploy changed the Swamp
  version, first set the current data aside in `rollback-<date>/` and restore
  the pre-change backup using the administrative identity named in the separate
  recovery approval, as in step 4 above. A first deployment is contained
  instead, as above.
- **The test set-aside and fresh setup:** a redeploy does not undo either.
  Before fresh setup, an approved recovery may rename the inventoried paths back
  without replacement, with writers stopped. After setup, keep both states and
  ask for an approved recovery; do not start either copy without approval.
- **The privileged ownership change:** with writers stopped, restore the
  recorded root owner and mode only under separate recovery approval and only if
  retained data stays protected. If the archive contains state, stop and ask for
  an approved recovery. Removing the administrative identity later needs its own
  approval and confirmation that nothing depends on it.
- **Public exposure:** make the app private again and check from outside that
  the address answers only with Amp's sign-in page or not at all.
- **A Box start:** stop the Box; its disk and data are kept, but running time
  already used is charged.
- **A deployment secret:** remove or replace it; a secret already read by the
  app may have been used and must be rotated.
- **Not undoable:** deleting the Box or an app, which deletes its data, and
  changes made to live data after the deploy. Never use either as an undo.

## Non-secret evidence to retain

Record the approval relay links, release commit and artifact checksums, Box and
app identifiers, public address, start and finish times, observed Box state, and
the deployed release identity. Identify the installed policy by its source
revision and full file checksum, record the hub's evidence that it loaded that
same policy, and retain the approved policy identity for comparison. Record
readiness, persistence and each authorized and denied synthetic check, including
failures and the recovery decision. Keep logs in an approved private location
after checking them for secrets and personal data; never include credentials or
snapshot contents.

The separate [Amp login](amp-login-runbook.md) and
[Desk cutover](desk-cutover-runbook.md) runbooks are also drafts. The old Desk
cutover procedure targeted an empty private app; it is not a tested procedure
for this shared public hub.
