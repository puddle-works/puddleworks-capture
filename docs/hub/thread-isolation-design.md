# Amp thread claim isolation

**Proposal for review, not an implemented login or permission to create one.**
One Amp thread must not renew, close or recover another thread's queue claim,
even if it knows the other thread's link and claim ID. The current shared
`user:amp` token does not meet that requirement. No workspace secret, broker,
server token or production grant has been created for this proposal.

## The existing check does not identify a thread

The queue workflows pass the server-authenticated `run.initiatedBy` to the
queue. The queue requires both that principal and the current claim ID for a
heartbeat or a holder's close. The opener can also cancel its own job, so a
worker must not receive the opener's identity. Direct access to the behavior
would let a caller supply `by` and bypass the workflow's actor binding.

The Amp adapter's `hub-beat.sh` uses one `user:amp` token for all threads.
It accepts the thread link from `AMP_THREAD_URL` and saves a separate claim
file per link. That helps well-behaved threads avoid accidental mix-ups; a
thread that can use the shared token can supply a different link and, if it
obtains the claim ID, act as the same server principal. A local file name,
file mode, thread link or `claimKey` is not proof of the caller's identity.

## Proposed boundary

Use a different server principal for each active Amp thread. The queue stays
tool-neutral: it checks the principal it already receives, not an Amp-specific
field. A trusted provisioner would authenticate the actual thread through a
non-forgeable Amp-provided identity and deliver only that principal's
short-lived server token to that thread's isolated runtime. `hub-beat` would
read that token from its private `HUB_TOKEN_FILE`, as it does now. Thread links
remain useful labels and retry keys, not authorization credentials.

This is conditional on proving both the identity and the delivery channel.
Neither is established by the current code or by the documented workspace
secret scopes. A workspace secret visible to every worker cannot itself be a
per-thread token or a shared key for minting one. A broker holding a workspace
secret must run outside worker access, authenticate each thread without trusting
its supplied link, and refuse to issue another thread's token. Do not put the
broker's administrative credential in a worker's environment, prompt, logs or
shared files. No such trusted broker or Amp thread attestation has been shown
to exist; do not implement or deploy this proposal on that assumption.

On a shared Mac, different threads may run as the same operating-system user.
An owner-only file is then not necessarily private between those threads. The
Mac needs a proven isolation and delivery mechanism too; separate orbs do not
prove the Mac case. If the runtime cannot protect one thread's token from
another, this proposal does not meet the requirement on that runtime.

## Grant and lifecycle requirements

- Give each thread only the reviewed queue workflows and result reads it needs.
  Do not give it queue behavior runs, token minting, admin, the opener's
  identity, or authority to agree a Capture request as the owner.
- Bind the token to exactly one server principal and one authenticated thread.
  Verify how tokens expire and are revoked on the chosen Swamp version; never
  assume changing a file revokes a token already issued.
- A resumed thread may recover its own claim only after its identity is
  authenticated again. A replacement token must map to the same principal
  while the claim is valid; another thread must get a different principal.
  After revocation or an expired lease, stop work until a permitted claim is
  confirmed. Record how stranded claims expire and how an operator handles a
  lost or compromised token without silently taking another thread's job.
- Keep server tokens out of shared workspace secrets, command arguments,
  state files, output and logs. Restrict token lifetime and clean up only the
  temporary files created for the session. Determine secure renewal, revocation
  and delivery separately for an orb and for the Mac before production use.

## Evidence required before choosing this route

1. Identify the actual Amp interface that attests a thread's identity, the
   provisioner's trust boundary and how the token reaches only that runtime.
   If no such interface is available, stop: a caller-supplied ID is not enough.
2. On a disposable hub with synthetic data and separately approved test
   credentials, let A claim and renew a job. Give B the job ID, claim ID and
   A's thread link: B's heartbeat, close and recovery must be refused while A
   still succeeds. B must also be unable to mint or obtain A's token or invoke
   the behavior directly. Test the opener's cancellation separately.
3. Repeat for two orbs and for the real Mac execution boundary, including two
   threads sharing an operating-system user. Test a copied token, an expired
   and a revoked token, a resumed thread, lease expiry and a replacement claim.
   A copied A token acting as A demonstrates a delivery failure, not success.
4. Independently review the provisioner, grants, token lifecycle and tests.
   Get the owner's separate approval through the portfolio manager before
   creating any live principal, token, secret or permission.

Until the evidence exists, do not claim cross-thread isolation or use the
shared `user:amp` credential for work requiring that guarantee. The earlier
shared-login decision in [ADR-0040](../adr/0040-amp-reaches-the-hub-on-the-capture-box.md)
still describes the unbuilt deployment; this proposal does not change it.
