# Amp Capture setup runbook

**Draft for review. Do not run this plan yet.** Amp's Capture is planned as an
app on the existing `capture` Box. It owns Amp's requests; the Mac Desk keeps
Herdr's. Reservoir is a separate app that receives read-only copies. No Desk
move is part of this plan. Y685 (a) and Y686 (a) allow a builder to claim on
Reservoir, with the source applying the claim on its next send; this route is
not built. The separate claim list and sender changes need their own review;
this runbook does not authorize them
([ADR-0042](../adr/0042-reservoir-copies-two-independent-captures.md)).

This document prepares questions and checks; it approves no live action. The
exact app, release, existing Box contents, access policy, setup and recovery
mechanisms have not been verified. Stop when a prerequisite is missing or a
result is uncertain. Do not use this draft to start or inspect the Box, create a
login, move data or change the Desk.

## Words used here

- **Quiescent** means all writers have been identified and stopped, and all
  in-flight writes have finished.
- **Identity-bound redeploy** means deploying a release configured to open the
  specific reviewed repository, and refusing to start if its identity differs.
- **Same-filesystem, no-replace move** means moving within one filesystem only
  if the destination does not exist; stop instead of overwriting it.
- **Set-aside** means the protected dated archive of the test state.
- **Principal** means an identity used to sign in and receive permissions.
- **Permitted derived outputs** are approved summaries of a check, such as a
  count, rather than the raw records or secrets it examined.

## Approvals and scope

The owner must separately approve each live action, including inspecting the Box
or its data; starting it or spending money; taking a backup or testing its
restore; deploying the exact release; exposing an address; running Box tests;
stopping the app or another writer; revoking, creating or storing credentials;
changing OS ownership; moving test storage; fresh setup; and importing real
records. A deploy or test approval covers none of the others. Record the
portfolio manager's relay, exact target, scope and time before each action. Stop
if approval, target or outcome is unclear.

Before requesting a deploy, also get approval for a specific containment plan
for this app, including who can make its endpoint private or stop this app if
access or policy checks fail. Verify containment from outside without affecting
other apps. An approval to contain this app does not authorize stopping the Box.
Do not delete a Box, app, archive or data as a recovery shortcut.

## Prepare and review offline

1. Identify the intended Box and Amp Capture app from existing records, without
   inspecting the live Box. Record what is known and unknown; do not assume the
   Box, app or its data directory is empty. Obtain separate approval before a
   live inspection. If an app or real data already exists, stop and develop a
   reviewed, separately approved preservation and transition plan. Do not reset
   or import over it.
2. Prepare an independently reviewed, reproducible release for Amp's Capture,
   with exact source and package versions, a pinned Swamp binary and checksum,
   app configuration and persistent storage layout. Establish whether its
   packages are published; publication needs separate approval. Plan Reservoir's
   release and storage separately. No release or production policy has been
   proved by this document.
3. Document every repository, runtime home, configuration, vault and other
   persistent path, including hidden entries and dependencies. Put the app's
   lasting state in its own `AMP_DEPLOYMENT_DATA_DIRECTORY`; stop if a required
   path or link escapes it. Startup must open only the reviewed active
   repository, verify its identity and refuse missing, unexpected or partial
   state. It must never initialize, reset or replace data to make startup work.
   Setup is a distinct, explicitly approved operation.
4. Review the Amp Capture authorization policy and credential lifecycle. Plan
   `user:amp` as Amp's own principal and a separate Capture builder, not the
   owner's identity. Prove on disposable data that the reviewed release maps
   identity correctly, permits only the intended work, cannot agree as the owner
   or impersonate another person, and refuses unauthorized calls. Do not assume
   an example grant file is the installed or loaded policy. Specify exact
   credential storage, audience, expiry, rotation, revocation and preapproved
   containment for an uncertain or partial creation. Never print, commit or pass
   credential values in arguments.
5. Write a backup and recovery plan naming the owner, protected locations,
   retention, how to freeze and enumerate all writers, and a scratch restore
   that verifies actual records and identities. Rehearse the complete setup,
   archive protection, failure and undo on disposable local data with the
   reviewed versions. A backup alone is not proof of recovery. Taking a live
   backup and testing its restore each need their own approval.
6. A Box thread with sudo can reach another app's files: app directories are not
   a security boundary. Before any Reservoir deployment or Reservoir thread on
   the Box, the owner requires a backup and proven scratch restore of an
   existing app, Reservoir threads confined by instruction to their own
   directory, a restricted hub port, and no service without sign-in (Y488 (a)).
   Each live backup and restore test needs separate approval. Apply reviewed
   access and recovery controls to Amp's Capture too.
7. Review a plan for synthetic Box tests, the test-data archive, fresh setup,
   identity-bound redeploy and non-writing empty checks below. Prove the exact
   metadata queries cover every person and request, including drafts, closed
   records and hidden state, without creating or changing them. Record the
   checks' permitted derived outputs and logs; never treat a failed or partial
   query as an empty result. Run no Box test without its separate approval.

The earlier Y643 material for the shared-hub design was reviewed on
`puck/reservoir-y643-round4-combined` at `a7d7014`. This two-app runbook
restates its empty-start and recovery safeguards for Amp's Capture. That review
does not approve this new plan or establish that its implementation exists.

## Test first, then preserve test storage

These steps are a sequence to review, not permission to execute. Record each
separate approval, including the approved containment and undo, before its
action. Keep real records out of the test app.

1. Under separate approvals, set up the exact reviewed test release and deploy
   it to the specified app. If a deploy can start a stopped Box, obtain separate
   approval for the start and its cost first. Verify the deployed release,
   repository identity and loaded access policy. If readiness, identity, access
   or containment cannot be verified, stop and carry out the approved
   containment; do not continue with an unknown server.
2. Under the separately approved Box-test scope, exercise startup, restart,
   persistence, intended Capture operations, an authorized call and an
   authentication and authorization refusal. Use only synthetic records and
   identities. Record writer history, exact test release and repository
   identity. Prove from the controlled test setup that no real record entered;
   if provenance or the writer list is uncertain, stop for a reviewed recovery.
3. After the full tests, before any real record enters, prepare Y643 (a)'s dated
   set-aside inside **this app's** storage and fresh active storage. List all
   writers, schedules, in-flight operations, test identities and credentials.
   Obtain separate approvals for inspection, stopping writers, revocation and
   refusal checks, archive protection, the move, fresh setup and any privileged
   OS change. Freeze external writers and wait for in-flight writes. While the
   controlled test server is still running, revoke the test credentials and
   verify each is refused; a stopped server proves no refusal. Then stop the
   server and confirm every writer is quiescent. If a step cannot be verified,
   keep writers stopped and request approved recovery.
4. Under the approved inspection, inventory every state path and hidden entry,
   including repository, runtime home, config, vaults, permissions, ownership
   and links, without exposing secrets. Stop on an unaccounted or escaping path.
   Backups and restore tests require their own approvals. Verify the separately
   reviewed disposable rehearsal proved archive protection across deploys and
   restarts, including a reviewed undo for the administrative identity and
   data-root ownership change. No sudo or OS change is authorized by this
   runbook alone.
5. With its own approval, create a unique dated archive inside this app's data
   directory and move the complete inventoried test state using the reviewed
   same-filesystem, no-replace operations. Never overwrite, delete or copy as a
   fallback. Protect the archive from the active app, including its secrets;
   verify the complete inventory and expected rename metadata after the move. On
   interruption or mismatch, leave every part in place, keep writers stopped and
   seek an approved recovery. Do not start a partial state.
6. Under separate fresh-setup approval, create new active storage only if the
   root contains exactly the reviewed setup lock and verified archive, and no
   unexpected entry or active state. Refuse a partial archive or escaping link.
   Verify the archive is unchanged and inaccessible to the active app and that
   the new repository identity differs from the test identity. Carry that new
   identity in a newly reviewed release; deploying and running it each need
   separate approval. Never reuse archived test credentials or start the old
   identity as the new active repository.
7. After separately approved fresh-identity deployment and run, verify the
   loaded policy and run the rehearsed non-writing metadata checks. Active
   Capture must contain no people or requests, including drafts and closed
   records; the archive must remain unchanged. Checks may retain only their
   reviewed derived outputs and logs. Do not make a test person or request to
   prove emptiness. If any result is nonempty, incomplete or uncertain, stop,
   contain the app under the approved plan and seek recovery. Never repeat fresh
   setup to erase evidence or make room.

## Begin real use only after separate approvals

After the fresh empty checks, and only under the corresponding approvals, create
the Amp Capture person, principal and credentials with the reviewed
least-privilege policy. Confirm the installed policy is the one actually loaded
and verify approved and refused actions without adding synthetic records beside
real data. The sender from Amp Capture to Reservoir needs a separate identity
and approval; its Reservoir and Capture permissions must follow the reviewed
claim-list design. `user:amp` is not that sender identity. Any builder's claim
permissions need a separate reviewed policy. The Mac sender and Desk changes
also remain separate decisions.

Any import or other first real write has its own source, target, scope and
approval; this plan does not require or authorize moving the Mac Desk. Keep the
dated test archive unchanged and protected, including in later backups. Removing
it needs a separate owner decision.

## Failure and recovery

Stop further rollout and preserve logs without secrets. Follow the containment
that was approved for this exact app and verify it from outside. Keep writers
stopped when data or identity is uncertain; identify every state already
changed, including possibly issued credentials, and escalate to the named
recovery owner and portfolio manager. Follow only the previously approved
credential containment; otherwise obtain separate approval for the specific
recovery action. Never retry a potentially completed write blindly.

For a failed upgrade, do not start an older Swamp release on data a newer one
may have changed. Under separately approved recovery, preserve the current state
in a unique rollback location, restore the quiesced pre-change backup and deploy
the identified previous release. Preserve subsequent writes for reconciliation;
never discard them. For a first deployment there may be no previous release:
contain the app and ask for a reviewed recovery. Archive deletion, data removal
and stopping other apps or the Box are not implied.
