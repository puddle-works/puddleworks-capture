# Reservoir hub deployment runbook

**Draft for review. Do not deploy from this document yet.** The combined Box
release, its exact versions and its production access policy are not prepared
or tested. The owner must separately approve the deploy, any Box start or
additional cost, credentials, publication and the Desk data move.

The intended destination is the owner's existing `capture` Box: one public
swamp serve holds the Capture requests behavior, Reservoir's read-only cache
and agent-exchange's separate queue. Amp and Herdr reach it over `wss://`.
Each Amp thread renews its own 60-minute lease between steps; no Box watcher
detects blocked threads. Until the hub is live, Building is the interim shared
signal, not an atomic lock. See [ADR-0040](../adr/0040-amp-reaches-the-hub-on-the-capture-box.md).

## Before asking to deploy

1. Produce and independently review a reproducible Box release that puts all
   three behaviors and their workflows in the **same** serve repository. Pin
   the Swamp binary with its checksum and the exact Capture and agent-exchange
   package versions or reviewed source commits. Record whether each package is
   published; publication needs its own approval. A local test copied source
   commits, so it does not prove a published Capture version includes the hub.
2. Build and test that release with disposable data. Verify startup, restart
   and persistence, all required workflow definitions, a successful authorized
   run and a specific authentication refusal. Exercise cache, queue and
   Capture together. The previous Box test used a different, throwaway app;
   it did not test this combined release.
3. Review the complete authorization policy before the app is public. Combine
   [the cache example](grants-hub.yaml) with agent-exchange's
   `docs/hub/grants-queue.yaml` and the Capture app's own grants; neither
   example alone is a complete policy. Give each principal only its necessary
   workflows and result data. Do not grant non-admins direct `run` on the
   cache, queue or Capture behavior: that would let them supply another actor.
   Verify that `user:amp` cannot agree as the owner.
4. Specify how the release stores its repository, Swamp home and config in
   `AMP_DEPLOYMENT_DATA_DIRECTORY`, how it backs them up, and how a restore is
   tested. The Box's persistent directory survives redeploys, not deletion.
   Record the existing app, data and release before choosing a deployment
   target. A second app has a separate data directory and cannot simply share
   the existing app's files; do not assume it runs in the same serve.
5. Check the current Box size, payer, schedule and projected cost with the
   owner. The last report named a `b1.tiny`; the published rate is $0.60 per
   running day, or $18 per 30 days continuously. Adding an app to an already
   running Box does not itself add a second Box charge. The actual future
   payer is not settled by the observed included-hour usage; check it rather
   than assuming. See [Amp Box pricing](https://ampcode.com/docs/boxes#sizes-and-pricing).

## Only after the owner's separate deploy approval

1. Confirm the exact reviewed release, deployment target, `wss://` address,
   public exposure and rollback plan. Do not create another Box, change its
   schedule, publish packages, create credentials or move data under a deploy
   approval. Each remains a separate approval.
2. Install only separately approved deployment secrets without printing them.
   Deploy the approved pushed release from a Linux x64 orb to the existing
   Box using its reviewed Box configuration. If the Box is stopped or the
   target differs from the approval, stop and ask rather than starting it.
3. Check the deployed commit, readiness and persistent data. Complete a human
   device sign-in if required. With separately approved test identities and
   synthetic data, check authorized and denied remote calls, the cache and
   queue, and the 60-minute heartbeat. Do not claim live Desk cutover from
   these checks.
4. On failure, stop further rollout and preserve logs without secrets. Restore
   the previously reviewed app release only after checking what it would
   change; never delete the Box or its data as a recovery shortcut.

The separate [Amp login](amp-login-runbook.md) and
[Desk cutover](desk-cutover-runbook.md) runbooks are also drafts. The old Desk
cutover procedure targeted an empty private app; it is not a tested procedure
for this shared public hub.
