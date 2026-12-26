# Second app data directory

**Proposal for review, not a deployment or a data-move plan.** If Reservoir
is a second app on the existing Box, it needs its own persistent data
directory. It cannot open another app's files simply because both apps run on
the same Box. The existing deployment and its actual data location have not
been inspected for this proposal.

## One app owns one hub repository

The proposed Reservoir app runs one swamp serve containing Capture requests,
the read-only request cache and the agent-exchange queue. This preserves the
single-hub decision in [ADR-0040](../adr/0040-amp-reaches-the-hub-on-the-capture-box.md).
A second Box app is a separate deployment, not a second process that shares
the first app's repository. Two independent repositories cannot provide one
atomic queue merely because they have the same data initially.

Amp supplies each deployment its own `AMP_DEPLOYMENT_DATA_DIRECTORY`. Amp's
[Box documentation](https://ampcode.com/docs/boxes) says each app's services
run as that app's own Linux user and cannot read other apps' files, secrets or
processes. The same page says this separates files but is **not a security
boundary**: apps share the Box's resources, can connect to each other's ports
and to services on the Box, and Box threads run as a user with sudo. Treat
every app on the Box, and everyone who can start a Box thread, as trusted with
Reservoir's data. Restrict the hub's own port through its access policy rather
than relying on app separation. The directory persists across redeployments,
but not Box deletion. A Box backup and a separately tested restore are still
necessary.

## Proposed layout and startup contract

Inside the second app's own data directory, keep separate subdirectories for
the swamp repository and persistent runtime home. If the chosen Swamp version
needs a separate config directory, keep that there too and record precisely
what it contains. These are proposed names, not paths observed on a Box:

```text
<second app data>/
  repo/          Capture, cache and queue definitions and runtime data
  swamp-home/    Swamp runtime home for this deployment
  swamp-config/  Swamp config, only if the reviewed release needs it
```

The release supplies the pinned binary and reviewed application files; the
app writes durable state only under its own data directory, not into the
read-only release or a sibling app's home. Set the repository path and
`SWAMP_HOME` explicitly. Determine the actual config and vault paths from the
chosen Swamp version before deployment; do not assume a directory list alone
captures every secret, token, datastore or external dependency. Deployment
secrets need their own approval and must not be committed or copied to logs.

At startup, require the supplied data directory and stop if it is missing,
unwritable, points outside the deployment's assigned storage, or contains a
partial or incompatible repository. Initialize a new repository only when a
reviewed first-start procedure proves it is genuinely new. A restart must open
the existing repository and preserve its identities, data and grants; it must
never delete, reset, reinitialize or silently replace them to make startup
succeed. Serialize first initialization so two starts cannot both initialize.
The exact path checks, initialization marker and failure handling need an
implementation and independent review.

Use the Box-provided port and the reviewed server binding and access policy.
Do not make an app public, start a stopped Box, create a credential, or deploy
it under this design: each needs the owner's separate approval through the
portfolio manager. The existing combined release and its production policy
are not yet built or tested.

## Evidence before any live use

1. With disposable data, initialize the second app's own directory and start
   the pinned combined release. Verify Capture, cache and queue are in the
   same serve and the expected grants permit and refuse the right calls.
2. With disposable data, write different synthetic records to each app,
   restart and redeploy the second app, and check both sets remain separate.
   Confirm the second app's service cannot read or write the first app's data.
   Also test a missing data root, a partial initialization and an incompatible
   repository: each must fail without altering either app's data. No live Box
   is needed for the initial directory and restart checks. Any actual Box
   deployment or trial waits for the owner's separate approval through the
   manager, including any Box start or cost.
3. Rehearse backup and restoration to a fresh scratch directory with all
   writers quiesced. Verify complete records and permissions, not only row
   counts. Identify any data outside the directory and show how its restore is
   handled without exposing secrets.
4. Independently review the release, startup, policy, evidence and recovery
   procedure. A later live move needs its own reviewed cutover plan, backup,
   writer freeze and owner approval; do not assume a second app can import or
   erase the first app's data. If the destination has accepted writes, preserve
   and reconcile them before rollback.

This proposal does not establish whether the named Box currently has an app,
where its data lives, or whether a second deployment is the approved target.
Those facts must be checked only with the required authorization.
