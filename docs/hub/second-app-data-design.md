# Second app data directory

**Design for review, not a deployment or a data-move plan.** The owner chose
this route ([ADR-0041](../adr/0041-reservoir-is-a-second-box-app.md)), but
nothing is built, deployed or moved. Running Reservoir as a second app on the
existing Box needs its own persistent data directory. Nobody has checked whether
an app is already deployed on the Box, what it holds or where its data lives.
"The first app" below means that app, if there is one.

## In short

Reservoir runs as its own app on the `capture` Box, keeping all its data in its
own folder, under the conditions below. The owner answered the route's two
questions (see "Owner decisions"). Every live step needs the owner's approval
relayed by the portfolio manager.

## Words used here

- **Swamp serve:** the Swamp program that runs a repository as a server that
  other machines and threads can call.
- **`SWAMP_HOME`:** the folder where Swamp keeps its own runtime files for one
  installation.
- **Grants:** the hub's access rules: which login may run which workflow or read
  which data.
- **Quiesced:** with every process and person that could write stopped.
- **Serialize:** make two starts take turns, so only one can set up the
  repository.
- **Cutover:** the moment authority over the records moves from one place to
  another.
- **Atomic queue:** a queue where two claims can never both win the same job,
  because one serve decides every claim in turn.

## When this route applies

[ADR-0040](../adr/0040-amp-reaches-the-hub-on-the-capture-box.md) decided one
swamp serve on the `capture` Box holding Capture, the request cache and the
queue (lines 47, 58-59 and 191-192). A second app keeps that decision **only if
the first app on the Box holds no Capture record and no queue.** Then the second
app's serve is the one hub, and the first app holds nothing that must agree with
it.

If the first app already holds a Capture record or a queue, two serves would
each hold part of what ADR-0040 puts in one. The owner decided against that
(Y487 (a)): those records move into Reservoir's serve under a reviewed cutover,
with its own backup, writer freeze and approval, so there is still one hub.

## One app owns one hub repository

The proposed Reservoir app runs one swamp serve containing Capture requests, the
read-only request cache and the agent-exchange queue. A second Box app is a
separate deployment, not a second process that shares the first app's
repository. Two independent repositories cannot provide one atomic queue just
because they start with the same data.

## Box apps share trust

Amp supplies each deployment its own `AMP_DEPLOYMENT_DATA_DIRECTORY`. Amp's
[Box documentation](https://ampcode.com/docs/boxes) says each app's services run
as that app's own Linux user and cannot read other apps' files, secrets or
processes. The same page says this separates files but is **not a security
boundary**: apps share the Box's resources, can connect to each other's ports
and to services on the Box, and Box threads run as a user with sudo.

A Box thread could therefore read or delete the first app's Capture records, by
mistake or otherwise. Nothing in this design can prevent that while sudo is
available. These controls reduce the risk and make a loss recoverable:

- Before any second-app deploy, and before any Reservoir thread runs on the Box,
  back up the first app's data directory and prove a restore of it on a scratch
  copy. Both the backup and that restore test need the owner's approval relayed
  by the portfolio manager.
- A Reservoir thread on the Box works only inside Reservoir's own data directory
  and never reads or changes another app's files. This is an instruction to the
  thread, not an enforced limit.
- Restrict the hub's port through its own access policy rather than relying on
  app separation.
- Run no service without sign-in on a Box shared by two apps, such as Capture's
  local viewer, because any app on the Box could reach it.

The owner accepted this remaining risk with these controls (Y488 (a); see "Owner
decisions"). They are prerequisites, not options.

## Proposed layout and startup contract

Inside the second app's own data directory, keep separate subdirectories for the
swamp repository and Swamp's runtime home. If the chosen Swamp version needs a
separate config directory, keep that there too and record exactly what it
contains. These are proposed names, not paths observed on a Box:

```text
<second app data>/
  repo/          Capture, cache and queue definitions and runtime data
  swamp-home/    SWAMP_HOME for this deployment
  swamp-config/  Swamp config, only if the reviewed release needs it
  set-aside-<date>/  retained test storage, only after the approved fresh setup
```

The release supplies the pinned binary and reviewed application files; the app
writes lasting state only under its own data directory. Set the repository path
and `SWAMP_HOME` explicitly. Determine the actual config and vault paths from
the chosen Swamp version before deployment; a folder list alone may miss a
secret, token, datastore or outside dependency. Deployment secrets need their
own approval and must never be committed or logged.

**Starting never sets anything up.** The start script opens the active `repo/`
and runtime folders, never a set-aside copy. It refuses to run if the data
directory is missing, empty, unwritable, outside the deployment's own storage,
or holds a partial, incompatible or unexpected active repository. It never
creates, resets, reinitializes or replaces a repository to make startup succeed.
A retained test folder alone is not an active repository.

**Setup is a separate command,** run only with the owner's approval relayed by
the portfolio manager. First setup requires an empty data directory. The one
fresh setup after Box tests may instead leave the verified dated test folder
inside that directory, as described below; it still requires every active path
to be absent. Setup takes a lock so two setups cannot both run, and records the
new repository's identity (its `repoId` in `.swamp.yaml`) outside the data
directory, in the reviewed release's configuration. The identity exists only
after setup, so it reaches the start script through a new release that carries
it, reviewed and approved like any other; the app is not started until that
release is deployed. From then on the start script checks that the active
repository it opens has that identity and stops if it does not. If no identity
has been recorded, the start script refuses to run: the first start after setup
is checked like every later one.

Use the Box-provided port and the reviewed server binding and access policy. The
combined release is proposed but not yet built or tested.

## Set aside the Box test storage (Y643 (a))

After the separately approved full Box tests, and **only before any real record
or live job has entered the hub**, the owner chose to keep the test storage
unchanged in a dated folder and set up fresh active storage. This is a proposed
change to the setup and startup contract, not an implemented reset. The
separately drafted deployment runbook records the sequence and separate
approvals. Stop if the test-only provenance cannot be established; a record that
merely looks made up is not proof.

Inventory the complete active repository, runtime home, config, vaults and any
other release state before a move. The reviewed release must identify every path
and dependency. If any required state is outside this app's data directory, or a
path or link escapes it, stop for a reviewed design and approval; do not leave
part behind or touch another app. With the app and every writer stopped, move
the complete active state by same-filesystem, no-replace renames into a new,
uniquely dated `set-aside-<date>/` under this app's data directory. If the
reviewed implementation cannot guarantee no replacement, stop. Never overwrite a
folder, copy as a fallback, delete anything, or treat a partly moved set as
complete. A failed or interrupted move keeps all parts in place and stops for an
approved recovery. Preserve file contents, permissions, ownership and links;
verify the full inventory before and after without exposing secrets. Record
expected location and filesystem rename metadata changes, such as change times;
any unexplained difference stops the rollout.

Fresh setup permits only the verified set-aside folder and the reviewed setup
lock or metadata at the data root. Unknown entries, a pre-existing active path,
an incomplete move or a link outside the root cause refusal without changes. It
creates new active paths and a new identity, leaving the archive untouched. The
reviewed release must keep the active app and routine writers from changing the
archive, and protect its secrets from access by the active app. If it cannot
enforce those limits, do not start it. A Box thread with sudo can still bypass
them, as described under "Box apps share trust". Check the saved inventory after
setup and start; a missing or changed archive stops the rollout. The fresh
identity must differ from the test identity and be carried by a new reviewed,
separately approved release before start. Starting checks the active identity as
above and never accepts the old test identity as the new one. The set-aside copy
and its sensitive runtime data stay protected on the Box and in later backups;
removing it is a separate owner decision. No test that writes to the fresh hub
is allowed before the first import. Only checks demonstrated not to write on the
pinned release may run there.

## Backups and version changes

- Back up and restore each app's data directory on its own. Restoring a whole
  Box would also roll back the other app; that needs the owner's approval and a
  plan to reconcile the other app's later changes.
- Before any Swamp version change, take a quiesced backup of Reservoir's data
  directory. If the change fails, roll back only to that backup, never to an
  older one, and keep the failed state for diagnosis.

## Live steps and how to undo them

Each step below needs its own approval from the owner, relayed by the portfolio
manager, and its undo must be ready before it runs.

- **Deploy the app.** Undo: redeploy the previous release; the Box keeps the
  live release and the two before it. If the deploy changed the Swamp version,
  the newer Swamp may already have changed the stored data, so never start the
  previous release on that data: stop the app, set its current data aside,
  restore the quiesced backup taken before the change (see "Backups and version
  changes"), then redeploy the previous release. The set-aside data, with any
  writes made after that backup, is kept for reconciliation, not dropped. A
  first deployment has no previous release, so its undo is to make it private or
  stop it, approved with the deploy.
- **Start the Box.** Undo: stop the Box. Its disk and data are kept; running
  time is charged until it stops. Stopping the Box also stops the first app and
  anything else on it, so that undo needs its own approval and a plan for the
  first app.
- **Make the app public.** Undo: make it private again and check from outside
  that its address answers only with Amp's sign-in page or not at all.
- **Create a credential** (login, token or secret). Undo: revoke it, check the
  hub refuses it, and remove any stored copy.

Never delete the Box, an app or its data as an undo.

## Evidence before any live use

All checks below use disposable data only. Any rehearsal on live data, and any
inspection of a live Box, needs the owner's approval relayed by the portfolio
manager.

1. With disposable data, set up the second app's own directory with the one-time
   command, then start the pinned combined release. Verify Capture, cache and
   queue are in the same serve and the grants permit and refuse the right calls.
2. With disposable data, write different synthetic records to two apps'
   directories, restart and redeploy the second app, and check both sets are
   unchanged. This proves the second app's own service keeps to its directory
   and survives restarts; it does not prove a Box thread with sudo is
   restricted. Also test a missing data root, an empty directory, a partial
   setup, a wrong repository identity and an incompatible repository: each must
   stop without changing either app's data. Stop the server in the middle of a
   write and check it restarts cleanly or refuses clearly, with nothing silently
   lost.
3. Rehearse backup and restore of the second app's directory to a fresh scratch
   directory with all writers stopped. Verify whole records and permissions, not
   only counts. List any data outside the directory and how it is restored
   without exposing secrets.
4. On a scratch copy of the pinned release, rehearse the dated set-aside and
   fresh setup. Verify test contents, permissions, ownership and links in the
   archive, accounting for the new paths and expected rename metadata changes;
   confirm the active identity is new and pinned. Startup must refuse an old
   identity, a partial move, an existing active path, an unknown entry and an
   escaping link. Check that the active app cannot read the archive's secrets or
   change the archive, and that the archive still matches its inventory after
   startup. Interrupt the move and verify it stops without overwriting, deleting
   or starting either copy. Verify the proposed post-setup checks leave the
   fresh storage unchanged. Record failures as well as successes.

Then independently review the release, startup, policy, evidence and recovery
procedure. A later live move needs its own reviewed cutover plan, backup, writer
freeze and owner approval. If the destination has accepted writes, preserve and
reconcile them before any rollback.

## Owner decisions

The owner answered both questions on 26 Dec 2026, confirmed as Y543 (a) and
recorded in [ADR-0041](../adr/0041-reservoir-is-a-second-box-app.md):

1. **If the first app already holds a Capture record or a queue** (Y487): (a)
   move them into Reservoir's serve under a reviewed cutover, keeping ADR-0040's
   single hub. This needs no new Box, but a reviewed cutover with its own
   backup, writer freeze and approval. Both apps on the existing Box share its
   running cost, about $0.60 per running day, or $18 per 30 days, for the
   `b1.tiny` size last reported. Not chosen: (b) two serves with an ADR amending
   ADR-0040, or (c) no second app.
2. **The Box-thread risk** (Y488): (a) accept it with the controls under "Box
   apps share trust". This needs no new Box and leaves the remaining risk
   described there. Not chosen: (b) Reservoir on its own Box, at about $18 per
   30 days more, or (c) no Reservoir on a Box yet.

Neither answer approves a live step. Inspecting the existing app, backing it up,
deploying, starting or paying for the Box, creating a credential and any cutover
each still need the owner's own approval.
