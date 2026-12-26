# Amp hub login runbook

**Draft for review. Do not create a login, token, Capture person or workspace
secret from this document yet.** Each is a live access change and needs the
owner's separate approval. The hub's production policy and a safe way to give
the secret to Amp threads as a token file have not been demonstrated.

## Approval in plain language

Creating an Amp login gives software access to the hub. The owner must approve
the exact person, permissions, token and secret storage separately from a
deployment or data move. Wait for the portfolio manager to relay each approval
and record its link, scope, target and time before making that change. A shared
login does not keep one Amp thread from acting on another thread's claim.

The chosen design gives Amp its own `user:amp` principal and a separate Capture
builder, not the owner's identity. Amp threads share that principal; their
thread links distinguish workers, but a thread with the shared token can read
claim IDs and act on another Amp thread's claim. Queue jobs must not contain
secrets. See [ADR-0040](../adr/0040-amp-reaches-the-hub-on-the-capture-box.md)
and agent-exchange's `docs/hub/grants-queue.yaml`.

## Before asking for the login

1. Review the combined hub deployment and its grant policy. Confirm the exact
   server, admin identity, intended token lifetime, rotation and revocation
   procedure, and which workspace members or projects can read a workspace
   secret. Stop if that audience is broader than the owner intends.
2. Define a distinct Capture person with builder permission and the principal
   `user:amp`. Do not reuse the owner's person or let Amp become the outcome
   owner of existing requests. Confirm the app maps the authenticated
   principal to that person and cannot agree as the owner.
3. Limit Amp to the queue claim, heartbeat, close and list workflows plus the
   queue result data, the hub list workflow plus its result data, and the
   Capture app workflows actually needed. Do not grant direct behavior runs,
   admin, secret-management or unrelated workflow access. Treat the example
   grant files as starting points, not proof of an installed policy.
4. On a disposable server with synthetic data, prove that the candidate
   versions enforce these grants: Amp can perform the approved builder actions
   and cannot agree as the owner, invoke unrelated workflows or impersonate a
   different person. The current local test minted no server token and did not
   test these permissions. Verify again on the approved hub after deployment.
5. Decide and review how the workspace secret reaches `hub-beat` as the
   owner-only `HUB_TOKEN_FILE` it expects in each orb and on the Mac, how that
   file is removed, and how rotation reaches existing threads. An Amp workspace
   secret alone is not evidence that this file exists. Do not print the token,
   pass it in an argument, put it in a prompt, or commit it.

## Only after the separate approvals are relayed

1. Record the manager's relay of the owner's approvals for the exact hub,
   Capture person, grants, token and workspace-secret scope. Stop if the
   approved scope or target is unclear or has changed. Check that the approved
   hub and exact principal are in use. Create the
   Capture person and link its login using the reviewed procedure. Apply the
   reviewed least-privilege grants; do not use a broader temporary grant.
2. An authorized hub administrator mints a server access token for
   `user:amp`. This is a server token, not a Swamp collective API key or the
   owner's personal login. Reveal it only into an owner-only temporary file,
   with shell tracing off, no terminal output and no trailing newline. If the
   transfer or identity is uncertain, stop rather than retrying blindly and
   follow the separately approved recovery procedure below.
3. In the orb, use Amp's secret management with scope `current-workspace` and
   `value_file` pointing to that file. Amp uploads its contents without putting
   them in the thread. Confirm the secret name and scope, never its value.
   Remove only the temporary file created for this action once storage is
   confirmed. A credential supplied by a person goes through Amp's masked
   dialog instead, never through a thread message.
4. Deliver the token file to a test thread using the reviewed mechanism.
   Verify the run identifies `user:amp`, the allowed operations work and the
   disallowed ones are refused. Do not use an owner's real request for a test.
   Stop and follow the separately approved recovery procedure if checks fail.

## If login creation stops partway

Stop using the incomplete login and record which person, grant, token and
secret were actually created, without recording secret values. Do not retry
until their states are known. Ask the manager for the owner's approval of the
specific recovery actions, including revoking a token or removing a grant or
secret, unless those actions are already explicitly covered by the relayed
approval. Confirm and record each completed recovery action; leave uncertain
state for an authorized administrator rather than guessing.

## Non-secret evidence to retain

Record the approval relay links, hub and principal identifiers, granted
workflow and data scopes, token name and expiry (not its value), secret name
and workspace scope, and time and result of each allowed and denied synthetic
check. Record the rotation and revocation owner and any incomplete action or
recovery decision in an approved private location. Do not retain credentials,
token contents or personal test data in the record.

No new Box is needed for this login. If the existing `b1.tiny` Box must run,
its published rate is $0.60 per running day, or $18 per 30 days continuously;
starting it or changing its schedule still needs separate approval. The actual
payer must be checked against [Amp's Box pricing](https://ampcode.com/docs/boxes#sizes-and-pricing).
