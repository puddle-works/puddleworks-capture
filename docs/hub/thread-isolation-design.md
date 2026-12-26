# Amp thread claim isolation

**Proposal for review, not an implemented login or permission to create one.**
No workspace secret, broker, server token or production grant has been created
for it.

## In short

- **What goes wrong today:** every Amp thread would reach the hub with one
  shared login, `user:amp`. A thread that learns another thread's claim ID can
  renew, finish or abandon that thread's queue job, because the hub sees the
  same login either way.
- **What would fix it for queue claims:** give each Amp thread its own login,
  delivered so that no other thread can obtain it. This needs a way to prove
  which thread is asking that has not yet been shown to exist.
- **What the owner would approve:** first a disposable test, and only if that
  passes, real per-thread logins. Each step needs the owner's separate approval
  through the portfolio manager (see "Evidence required" below).

## Words used here

- **Principal:** the login the hub sees for a call, such as `user:amp`.
- **Provisioner:** the trusted program that creates a login and token for one
  thread and hands it over.
- **Broker:** a provisioner that runs as a separate service and issues tokens
  on request.
- **Attestation:** proof, supplied by Amp rather than by the thread itself, of
  which thread is asking.

## What this covers

The isolation proposed here covers **queue claims only**: claim, heartbeat and
close on the agent-exchange queue. It does not cover Capture's own steps, and
it does not make reads private.

**Capture steps stay a separate open question for the owner.** An Amp thread
also marks a request Building and records a build result through the Capture
app ([ADR-0040](../adr/0040-amp-reaches-the-hub-on-the-capture-box.md), lines
64-71). Capture maps the signed-in principal to one person in its people list
(`extensions/models/_lib/capture/services.ts:523-527`; the person's
`principal` field at `extensions/models/_lib/domain/model.ts:54`; README lines
280-283). Two choices are open, and this proposal does not pick one:

1. The shared `user:amp` login stays for Capture steps, so one thread can still
   take Capture steps on a request another thread is building.
2. Each thread also gets its own Capture person, created behind the same
   approval gate as its queue login. Each is a live entry in Capture's people
   list that must be removed when its thread ends, and it rests on the same
   unproven thread identity as the queue login.

Under either choice, `user:amp` loses its queue claim, heartbeat and close
grants (agent-exchange@0bb6072 `docs/hub/grants-queue.yaml:46-57`), because
claims move to the per-thread logins.

**Reads stay shared.** The example grants let `user:amp` read the whole queue
and the whole request cache (agent-exchange `docs/hub/grants-queue.yaml`, the
`data:agent-exchange-queue` read for `user:amp`; this repository's
`docs/hub/grants-hub.yaml:29-32`). Any thread with read access can see every
job's claim ID. Isolation therefore rests on the hub refusing a claim ID from
the wrong principal, not on hiding the ID. Limiting reads per thread would need
its own proof.

## The existing check does not identify a thread

Each claim below cites the code it rests on. Citations name the repository and
commit read on 26 December 2026.

- The five queue workflows pass the server-recorded `run.initiatedBy` to the
  queue as `by` (agent-exchange@0bb6072: `workflows/workflow-queue-claim.yaml:44`,
  `workflow-queue-heartbeat.yaml:42`, `workflow-queue-close.yaml:39`,
  `workflow-queue-open.yaml:43`, `workflow-queue-list.yaml:41`).
- A heartbeat or a holder's close needs both the current claim ID and the same
  principal that claimed (agent-exchange@0bb6072:
  `extensions/models/queue.ts:232-247`). ADR-0038's summary of `close` does not
  mention the principal check; the code does.
- The opener can cancel its own job without a claim ID
  (agent-exchange@0bb6072: `extensions/models/queue.ts:403-412`), so a worker
  must not be given the opener's login.
- The queue methods take `by` as an ordinary argument
  (agent-exchange@0bb6072: `extensions/models/queue.ts:54`, `73`, `91`, `107`,
  `120`). Anyone allowed to run the behavior directly could therefore name
  another principal; only the workflows bind it to the real login.
- The Amp adapter `hub-beat.sh` reads one `user:amp` token from
  `HUB_TOKEN_FILE`, takes the thread link from `AMP_THREAD_URL`, and keeps a
  claim file per thread (amp-thread-control@62cfd33:
  `skills/hub-beat/hub-beat.sh:13-15`, `31-32`). Its default lease is 3600
  seconds (`hub-beat.sh:16`, `37`).

That per-thread claim file helps well-behaved threads avoid mix-ups. It is not
proof of identity: a thread holding the shared token can supply any link and,
with a claim ID it has read, act as the same principal. A file name, file mode,
thread link or `claimKey` does not identify the caller.

## Proposed boundary

Use a different server principal for each active Amp thread. The queue stays
tool-neutral: it checks the principal it already receives, not an Amp-specific
field. A trusted provisioner would authenticate the actual thread through an
Amp attestation and deliver only that principal's short-lived server token to
that thread's own runtime. `hub-beat` would read that token from its private
`HUB_TOKEN_FILE`, as it does now. Thread links remain labels and retry keys,
not credentials.

This depends on proving both the attestation and the delivery. Neither is
established by the current code or by the documented workspace secret scopes.
A workspace secret visible to every worker cannot itself be a per-thread token
or a shared key for minting one. A broker holding a workspace secret must run
outside worker access, authenticate each thread without trusting the link it
supplies, and refuse to issue another thread's token. Keep the broker's
administrative credential out of every worker's environment, prompt, logs and
shared files. No such broker or Amp attestation has been shown to exist; do not
build or deploy this proposal on that assumption.

On a shared Mac, different threads may run as the same operating-system user.
An owner-only file is then not private between those threads. The Mac needs a
proven isolation and delivery mechanism too; separate orbs do not prove the Mac
case. If the runtime cannot protect one thread's token from another, this
proposal does not meet the requirement on that runtime.

## Grant and lifecycle requirements

- Give each thread only the reviewed queue workflows and result reads it needs.
  Do not give it direct behavior runs, token minting, admin, the opener's login,
  or authority to agree a Capture request as the owner.
- Bind each token to exactly one server principal and one attested thread.
  Verify how tokens expire and are revoked on the chosen Swamp version; never
  assume that changing a file revokes a token already issued.
- Make each token last at least the 60-minute lease plus a margin for a slow
  step, so a working thread is not cut off mid-lease. Renewal must not depend
  on the hub and the provisioner both being up at the same moment.
- Plan for downtime. If the hub is down, the thread stops work that needs the
  claim and retries later; its lease may run out and the job pass to another
  thread. If the provisioner is down, no new or renewed token is issued and the
  thread stops at its next claim step. Neither case may fall back to the shared
  login.
- Before recording a result, the thread confirms its claim is still current;
  if another claim holds the job, it stops and records nothing.
- A resumed thread may recover its own claim only after it is attested again. A
  replacement token must map to the same principal while the claim is valid;
  another thread must get a different principal. Record how stranded claims
  expire and how an operator handles a lost or compromised token without
  quietly taking another thread's job.
- Keep server tokens out of shared workspace secrets, command arguments, state
  files, output and logs. Clean up only the temporary files the session
  created. Decide renewal, revocation and delivery separately for an orb and
  for the Mac.

## Evidence required before choosing this route

"Live" below means anything other than a disposable test: a real hub, a real
login or token, or the owner's Mac.

1. Identify the Amp interface that attests a thread's identity, the
   provisioner's trust boundary, and how the token reaches only that runtime.
   If no such interface exists, stop: a caller-supplied ID is not enough.
2. **Before this step, record the owner's separate approval, relayed by the
   portfolio manager, for the disposable hub, every test login and token it
   needs, and any test on the Mac.** Then, on that disposable hub with
   synthetic data, let thread A claim and renew a job. Give thread B the job
   ID, claim ID and A's thread link: B's heartbeat, close and recovery must be
   refused while A still succeeds. B must also be unable to mint or obtain A's
   token or run the behavior directly. Test the opener's cancellation
   separately.
3. Repeat for two orbs and, under the same approval, for the real Mac
   boundary, including two threads sharing an operating-system user. Test a
   copied token, an expired and a revoked token, a resumed thread, hub and
   provisioner downtime, lease expiry and a replacement claim. A copied A token
   acting as A shows a delivery failure, not success.
4. Independently review the provisioner, grants, token lifecycle and tests.
   Get the owner's separate approval through the portfolio manager before
   creating any live principal, token, secret or permission.

## Status of the requirement

The requirement that one thread must not act on another thread's claim is
**proposed here, not decided by the owner**. The owner's recorded decision,
AMPAUTH (a) in [ADR-0038](../adr/0038-reservoir-hub-cache-and-queue.md)
(lines 196-200), gives all Amp threads the one shared `user:amp` login, and
[ADR-0040](../adr/0040-amp-reaches-the-hub-on-the-capture-box.md) still
describes that unbuilt deployment. This proposal does not change either. Until
the owner decides and the evidence exists, do not claim cross-thread isolation
or use the shared login for work that needs it.
