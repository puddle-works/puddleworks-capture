# Amp hub login runbook

**Draft for review. Do not create a login, token, Capture person or workspace
secret from this document yet.** Each is a live access change and needs the
owner's separate approval. The hub's production policy and a safe way to give
the secret to Amp threads as a token file have not been demonstrated.

Create the operational Amp login only after every planned import and its
separately approved checks: the Desk import in the
[Desk cutover runbook](desk-cutover-runbook.md) and, if it applies, the first
app's import. A person created beforehand would make the fresh destination
nonempty. The login and every credential still need their own approvals.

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

## Words used here

- **Principal:** the login the hub sees for a call, such as `user:amp`.
- **Grants:** the hub's access rules: which principal may run which workflow or
  read which data.
- **Orb:** an Amp sandbox machine where a thread does its work.
- **Token:** the server access credential for a principal; anyone holding it
  acts as that principal until it is revoked.

## Before asking for the login

1. Review the combined hub deployment and its grant policy. Confirm the exact
   server, admin identity, intended token lifetime, rotation and revocation
   procedure, and which workspace members or projects can read a workspace
   secret. Stop if that audience is broader than the owner intends.
2. Define a distinct Capture person with builder permission and the principal
   `user:amp`. Do not reuse the owner's person or let Amp become the outcome
   owner of existing requests. Confirm the app maps the authenticated principal
   to that person and cannot agree as the owner.
3. Limit Amp to the queue claim, heartbeat, close and list workflows plus the
   queue result data, the hub list workflow plus its result data, and the
   Capture app workflows actually needed. Do not grant direct behavior runs,
   admin, secret-management or unrelated workflow access. Treat the example
   grant files as starting points, not proof of an installed policy.
4. On a disposable server with synthetic data, prove that the candidate versions
   enforce these grants: Amp can perform the approved builder actions and cannot
   agree as the owner, invoke unrelated workflows or impersonate a different
   person. The current local test minted no server token and did not test these
   permissions. After every planned import, verify on the approved hub only
   through separately approved owner-directed real work or checks proven not to
   create or change a person, request, cache row or job. Record permitted
   derived check outputs and logs. Do not create synthetic records alongside
   real data.
5. Decide and review how the workspace secret reaches `hub-beat` as the
   owner-only `HUB_TOKEN_FILE` it expects in each orb and on the Mac, how that
   file is removed, and how rotation reaches existing threads. An Amp workspace
   secret alone is not evidence that this file exists. Do not print the token,
   pass it in an argument, put it in a prompt, or commit it.
6. Write and review an emergency-containment plan for this exact hub, login,
   token and secret before creating any of them. Name the administrator who can
   promptly revoke the token, how to verify revocation, who can disable the
   login and grants, who can remove the workspace secret and delivered token
   files, and who will perform each step if the first person is unavailable.
   Include how to identify and revoke a token when minting's outcome is
   uncertain, and an approved way to disable access if it cannot be identified
   or revoked. Cover an uncertain transfer, failed identity or access check, and
   a failure after only some resources exist. Record how to stop dependent
   threads and how to escalate if revocation or a removal cannot be confirmed.
   Obtain the owner's approval of this specific plan through the manager before
   creating the login; record the relay, target, scope and time. A generic
   approval to create a login does not approve containment.

## Only after the separate approvals are relayed

1. Record the manager's relay of the owner's approvals for the exact hub,
   Capture person, grants, token, workspace-secret scope and emergency plan.
   Confirm every planned import, including the Desk and any applicable first
   app, and its checks have completed. Stop if the approved scope or target is
   unclear or has changed, or if the named responders cannot perform the
   approved containment promptly. Check that the approved hub and exact
   principal are in use. Create the Capture person and link its login using the
   reviewed procedure. Apply the reviewed least-privilege grants; do not use a
   broader temporary grant.
2. An authorized hub administrator mints a server access token for `user:amp`.
   This is a server token, not a Swamp collective API key or the owner's
   personal login. Reveal it only into an owner-only temporary file, with shell
   tracing off, no terminal output and no trailing newline. If the transfer or
   identity is uncertain, stop rather than retrying blindly and immediately
   carry out the preapproved containment plan below.
3. In the orb, use Amp's secret management with scope `current-workspace` and
   `value_file` pointing to that file. Amp uploads its contents without putting
   them in the thread. Confirm the secret name and scope, never its value.
   Remove only the temporary file created for this action once storage is
   confirmed. A credential supplied by a person goes through Amp's masked dialog
   instead, never through a thread message. On a failed or uncertain transfer,
   immediately carry out the preapproved containment plan below.
4. Deliver the token file to a test thread using the reviewed mechanism. Verify
   the run identifies `user:amp`, the allowed operations work and the disallowed
   ones are refused. Use only separately approved owner-directed real work or
   checks proven not to create or change a person, request, cache row or job;
   never create synthetic records beside real data. Record permitted derived
   outputs and logs. Stop and immediately carry out the preapproved containment
   plan if checks fail or their result is uncertain.

## If login creation stops partway

Stop the dependent threads and use of the incomplete login. Immediately run the
preapproved containment plan: an authorized administrator revokes any minted
token, verifies that it is refused, and disables the login and grants where the
plan requires. The named owners remove any workspace secret and delivered
temporary token files covered by the plan. Do not wait for another approval for
actions already explicitly approved in that plan. If a token may have been
minted or delivered, treat it as exposed until revocation is confirmed. If any
step cannot be performed or verified, immediately escalate to the named
administrator and the manager, keep the login and threads out of use, and record
the unresolved exposure. Containment cannot recall a token already copied
elsewhere; revocation is what stops its use on this hub.

Record which person, grant, token and secret were actually created and which
containment steps succeeded, failed or remain uncertain, without recording
secret values. Do not retry until an authorized administrator has established
the state. Ask the manager for the owner's approval of any additional action
outside the preapproved plan before taking it.

## Non-secret evidence to retain

Record the approval relay links, hub and principal identifiers, granted workflow
and data scopes, token name and expiry (not its value), secret name and
workspace scope, and time and result of each allowed and denied check. Record
the installed policy's identity and evidence that the running hub loaded it, as
specified in the deployment runbook. Record the rotation and revocation owner
and any incomplete action or recovery decision in an approved private location.
Do not retain credentials, token contents or personal test data in the record.

No new Box is needed for this login. If the existing `b1.tiny` Box must run, its
published rate is $0.60 per running day, or $18 per 30 days continuously;
starting it or changing its schedule still needs separate approval. The actual
payer must be checked against
[Amp's Box pricing](https://ampcode.com/docs/boxes#sizes-and-pricing).
