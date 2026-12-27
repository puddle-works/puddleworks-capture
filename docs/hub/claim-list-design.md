# Reservoir claims: design for review

**Owner decisions recorded; protocol not built or approved to run.** The owner
chose Y685 (a): requesters use their local Capture; builders can pull from
Reservoir or their local Capture. A builder records a claim on Reservoir, and
the source sender applies it in the source Capture on its next send. The request
copies stay read-only. Y686 is recorded as answered (a): Reservoir has its own
`Claimed` status with a lease, followed by `Building` or `Claim refused` with a
reason. The claim lasts while its builder reports that it is still working and
lapses if those reports stop. The owner has also chosen:

- Y712 (a): extend agent-exchange's queue for Reservoir's claim list.
- Y713 (a): a 60-minute claim lease, with a report every 10 minutes.
- Y714 (a): each builder and each source sender has its own login.
- Y715 (a): keep a stale pickup reserved with a durable record, and block
  reassignment while its outcome is uncertain.

The detailed protocol below remains a proposal for review, not a claim that
these guarantees already exist.

Nothing here approves live service, Box or Mac changes, credentials, a deploy,
publication, or a data move. Y488's Box controls and Y643's test-storage
safeguards still apply. A later implementation and its test need their own
review and approvals.

## Copies and claims have different jobs

The source Capture remains authoritative for its requests. Its sender refreshes
read-only copies on Reservoir, and the builder picks a source-qualified request
from the list. The proposed claim list is separate writable state: a claim names
the source, the request ID within that source, the builder and its lease. The
displayed source number helps people identify it but is not sufficient to
identify the request across Captures. A claim never edits a cached request copy.

Reservoir would show `Claimed` while the source has not confirmed application.
If the source applies it successfully, Reservoir can show `Building`; if the
source rejects it, show `Claim refused` and the reason. Neither a successful
claim on Reservoir nor a stale copy proves the source has started Building. A
claimant must not start work until Reservoir shows `Building`; `Claimed` is not
permission to build. The exact display and recovery of an expired lease still
need review.

## Source pickup must survive retries

The current sender reads changed shared requests and sends them to the hub. It
does not pick up claims; when an incremental read finds no changes, it exits
before contacting the hub. The proposed sender must check for its source's
pending claims on every scheduled send, including this empty-read case. A
failure to read or apply claims must remain visible and retryable; advancing a
request-list checkpoint must not silently acknowledge a claim.

Before applying a claim, the source must check that it names its own request,
that the builder is authorized there, and that the request can start Building.
Capture's current `start_building` can refuse a request and restricts who may
act within Capture's people list, but a local caller can choose the `as`
identity. Preventing a sender from impersonating a builder therefore needs an
enforced boundary, not just a rule for the sender. The identity mapping and
source permissions need their own reviewed design.

Retries and lost acknowledgements must not cause duplicate effects or let an old
claim apply after a replacement has been permitted. A check followed by a
separate write can race with expiry or reassignment; the implementation must
establish how it prevents that race across Reservoir and the source before it
claims that guarantee. The proposed reservation below may let an already
dispatched claim apply after expiry, while blocking a replacement and
withholding permission to build. A source refusal or a disconnected source must
not be reported as `Building`.

If the source starts Building but the acknowledgement is lost, a retry of
`start_building` would be refused because the request is already Building.
Capture does not currently record which claim caused that transition. The
protocol must recognize the same claim's prior application rather than show a
false `Claim refused`; how it does so remains open. If a lease lapses after the
source starts Building, Capture has no transition directly back to Agreed, and a
later `start_building` is refused. Recovery needs a reviewed design and must not
silently discard work or assign another builder while the first may still be
working.

## The claim list needs its own authority

The claim list must serialize competing claims for the same source request and
retain enough identity to recognize a retry and reject stale holders. It needs
separate permissions for a builder to claim and a source sender to pick up and
acknowledge only its own claims. Read access to request copies alone must not
grant either capability. Renewal and expiry behavior, cancellation, recovery,
the identity mapping and the exact data contract remain for review.

The existing `@puddleworks/agent-exchange/queue` has claims and leases, but its
open-job and holder model is not automatically a source pickup protocol. Y712
(a) chooses to extend it; its specification and permissions must be checked
before designing that extension. The current request-cache grants only describe
sending and reading copies, not claim pickup.

## Decisions and proposed protocol

The owner chose (a) for each decision below. The detailed mechanisms and costs
are still proposals, not implemented guarantees; the other options are retained
as alternatives considered, not selected. The decisions work together, but do
not by themselves make the route safe. Request copies remain read-only, the
builder waits for the source, and each source stays usable locally while
Reservoir is offline. Claims cannot be made or renewed on an unreachable
Reservoir. If a source is offline, its pending claims cannot become `Building`;
show the delay rather than claiming the source accepted them.

### 1. Which claim list should Reservoir use?

- **(a) Reuse and extend agent-exchange's queue (Y712).** Keep its tool-neutral
  job and heartbeat concepts, adding a separate, reviewed source-pickup and
  recovery contract. One open job must represent exactly one
  `(source, request ID)` while it is eligible, even if different senders retry.
  Hide generic operations that could bypass the new contract; restrict direct
  behavior access. **Cost:** the published queue would need a new contract and
  version: refuse heartbeats after expiry; keep reserved jobs from generic
  reassignment; enforce a queue-wide opaque key across openers for each source
  request; and distinguish authenticated builders rather than trust the
  free-text `worker` label. These may need queue, workflow and identity changes
  in both packages, a compatibility and migration review, tests, and separately
  approved release and publication. The current queue alone cannot provide these
  rules.
- **(b) Build a Capture-specific claim list.** Keep agent-exchange unchanged and
  implement identity, pickup, leases and recovery in a separate hub behavior.
  **Cost:** a second implementation to test and maintain, but no queue migration
  or changes to its other users.
- **(c) Use the queue unchanged behind an adapter.** The adapter owns all
  additional state and prevents unsafe generic queue access. **Cost:** two
  stores and a more difficult recovery protocol; this is viable only if the
  adapter can enforce every invariant despite queue expiry and its independent
  writes. A wrapper alone does not establish that.

The existing queue serializes methods on one behavior, not across Reservoir and
source Capture. Its open key is scoped to the opener login and queue, not
globally to a source request. A stale job can be reclaimed; a late heartbeat can
also renew an expired claim if nobody has reclaimed it yet. A claim ID protects
queue operations after replacement, not an independent source write. The example
grants let any holder of queue-data read access see every job, and `worker` is a
caller-supplied label, not authentication. These are facts about the existing
queue, not guarantees for a proposed adapter.

Swamp's `design/primitives/behaviors.md` and `design/primitives/workflows.md`,
as summarized in its architecture guide, distinguish a behavior's typed
operations from a workflow that coordinates them. Its method-concurrency guide
says a lock covers one behavior instance; workflow steps do not hold all
behaviors' locks together. Neither supplies an atomic transaction across the two
Captures and Reservoir.

### 2. How long should a lease last?

- **(a) 60 minutes, report every 10 minutes (Y713).** Use Reservoir's clock to
  decide expiry. A report of `alive` or `blocked` renews the lease; blocked
  still needs a person to answer. The builder stops starting new work when it
  cannot confirm renewal and waits for a safe recovery. **Cost:** a stopped
  builder may take up to an hour to show as stale, plus any recovery delay; each
  active builder needs reliable periodic reporting.
- **(b) 15 minutes, report every 3 minutes.** This matches the queue's default
  duration. **Cost:** faster detection, but more reports and false expiry during
  interruptions or a slow source pickup.
- **(c) 4 hours, report every 30 minutes.** This tolerates longer interruptions.
  **Cost:** a stopped builder occupies the claim much longer and status is less
  timely.

The chosen lease and reporting interval do not by themselves make reassignment
safe. A claim may expire while its source is offline or while pickup is in
flight. Expiry ends the builder's lease, but it is not proof that source
application or external work has stopped. The recovery decision below controls
when another claim is safe.

If Reservoir is unreachable longer than the lease, every affected claim lapses
even if its builder is still working. Any request already Building through that
claim needs explicit recovery; a long outage can therefore create many recovery
tasks. As a proposed conservative rule, a builder that cannot confirm renewal
pauses its current claimed work as well as starting no new work, including
further external changes, until the lease is confirmed or recovery authorizes it
to resume. An operation already in flight may still finish: pausing is an
instruction to the builder, not a guarantee that an external system cancelled
it. A local Capture can still be used independently; the builder whose claim
lapsed must not bypass it by starting the same request locally. This does not
add a Reservoir check to another builder's local route.

### 3. Whose claim is it, and who can apply it?

- **(a) Authenticate each builder and each source sender separately (Y714).**
  Reservoir records the authenticated builder principal, a distinct claim ID and
  a source-qualified request ID. The source maintains an explicit, reviewed
  mapping from that principal to a person in its own Capture; on pickup it
  checks the mapping, current request role, agreed version and permission to
  start Building. A source-specific sender can pick up and acknowledge only its
  own source's claims. A dedicated source operation records both the
  authenticated claimant and sender, and applies the checked action using the
  verified claimant rather than a sender-supplied `as`. It must obtain or verify
  the claim and principal from the authenticated Reservoir; Reservoir must
  authenticate and scope the source's acknowledgement. Only the builder may
  renew its claim; read access alone grants no mutation. **Cost:** identities,
  mappings, narrowly scoped grants and revocation need setup and review on each
  source; a missing or revoked mapping refuses the claim with a reason.
  Enforcing this boundary requires a served source workflow bound to
  `run.initiatedBy`, plus isolation that denies the sender direct access to the
  source's methods and data. A local sender with direct repository access can
  still call existing methods under another `as`; without that isolation, the
  restriction is only an instruction. The sender's current local `list_requests`
  read must also move behind a served workflow that binds `run.initiatedBy` to
  an authorized Capture person and has the appropriate read permissions. The
  existing served Capture `list_requests` workflows accept a caller-supplied
  `as` and do not enforce that binding. Building and operating this boundary has
  a cost, particularly on the Mac. These workflows and their grants do not exist
  yet.
- **(b) Use a shared builder principal per tool.** Map each tool's principal to
  a source person and record a thread or worker label for visibility. Apply the
  same source permission and sender restrictions as in (a). **Cost:** setup is
  simpler, but threads sharing a principal can act on one another's claims; an
  untrusted worker label cannot separate them or prove who performed work.

The current Capture `start_building` requires a request participant with the
right role; an outcome owner must also be marked as a builder. Stand-in agents
cannot take this action. The existing local sender runs with an `as` value, and
local method calls are not grant-checked. A served workflow can bind its caller,
but does not stop direct local access by itself. The new operation must not
bypass Capture's role rules, and a changed role, version or status must be
checked at application, not inferred from an old cache row.

### 4. What happens when expiry races with pickup?

- **(a) Reserve pickup and reconcile uncertainty (Y715).** Under one Reservoir
  claim authority, atomically reserve a live claim for pickup before sending it
  to the source. The reservation survives lease expiry and prevents a
  replacement while the source outcome is unknown. At the source, a single
  serialized operation checks the source, claim ID, mapped permission, agreed
  version and current request state, and durably records the claim ID together
  with either its Building transition or its refusal. A retry returns that same
  result, including after a lost acknowledgement. The source refuses a released
  request with a reason. Local changes compete at that same source authority:
  application must serialize with every way into Building, including
  `start_building`, `record_build_result`, `record_delivery`, router tests and
  acceptance tests, including through the `app_step` wrapper. It must also
  account for competing state changes through `run_batch` and `act_for`, and
  snapshot import, which can add a request already in Building. The current
  batch and `act_for` do not themselves start Building; import skips existing
  requests. Whichever applicable transition is accepted first decides the
  result; an already Building request is not attributed to an unrelated claim.
  **Cost:** both sides need durable protocol state and recovery tooling; a
  disconnected source can hold a request in an uncertain state indefinitely.
  Storing claim outcomes on requests requires a model field, an upgrade path for
  old records, a Capture type version change, snapshot export and import
  handling, and tests. Another storage design must provide equivalent durable,
  atomic behavior and migration coverage.
- **(b) Require a source-side person to settle every expired pickup.** Stop
  automatic reassignment when a pickup might have been sent. The person checks
  the source and records a durable accept or refusal for that claim. A refusal
  must fence delayed application before a new claim can proceed; an acceptance
  means resolving Building and any old work first. **Cost:** this replaces only
  automatic reconciliation, not the source-side claim-ID record and serialized
  apply in (a). Those are still needed to return the original result after a
  lost acknowledgement even while the lease is live and to fence delayed
  application. A person must investigate interruptions and a source outage
  delays recovery; a verbal check alone cannot fence an already delayed pickup.

The source serialization is a requirement, not a verified property of the
proposed route. Before relying on it, test that the chosen lock or other
authority covers separate source processes and every mutation route, including
the Mac Desk's local CLI and any served or router process. A per-behavior lock
in one process alone would not establish that.

For (a), expiry before reservation lets Reservoir refuse pickup and retire that
claim: no source may apply a claim without a valid, authenticated reservation.
Once a claim lapses, a late heartbeat must not renew it, even if no replacement
has been claimed. This differs from the current queue's behavior. If expiry
occurs after reservation, show the lease as lapsed and do not tell the builder
to start, even if a delayed source application succeeds. Reconcile the durable
source result first. To abandon an uncertain pickup, the source must durably
record a refusal or cancellation for that exact claim under the same
serialization as application; only an acknowledgement of that terminal record
permits release at Reservoir. A delayed application then sees the record and
cannot apply. If the source already entered Building, keep it assigned for
explicit recovery: Capture has no direct Building-to-Agreed transition, and
nobody may quietly start a replacement. A safe recovery must also account for an
old worker's possible external side effects; neither a claim ID nor lease expiry
can cancel or fence changes in another system.

Reservoir must never display `Building` merely because it reserved a pickup. It
may show `Building` only after the source's durable success is acknowledged and
the builder still holds a valid lease; otherwise show the lapsed or uncertain
condition and its recovery reason. A source refusal becomes `Claim refused`. The
precise expired-state label remains an implementation and usability choice.
Repeated reports, sends and acknowledgements must be idempotent, and source
pickup must run even when there are no changed request copies.

## Matching IDs do not establish a move

The current hub list groups by request ID alone and can label an older row as
moved to a different source. Two independent sources can contain the same ID
without any transfer. A proposed correction is to keep each `(source, ID)` row
and avoid a move label unless a separately established move exists. The public
list contract and any existing `movedTo` consumers need review before choosing
whether to retain a nullable field or change it. Review the same-ID exclusion in
`likelyRepeats` together with `movedTo`, so matching IDs from independent
sources are not hidden from both signals. A claim itself is not proof that a
request moved. This is a design for a later fix; it changes no code.

## Checks before relying on the route

On disposable data and a separately approved loopback-only setup, exercise two
sources with overlapping numbers and IDs, independent sender state, and both
changed and unchanged request lists. Check competing builders, lease expiry,
source refusal, an offline source, a lost acknowledgement after Building and
retry, and a lease lapse after Building and recovery. Include a stale claim
racing with reassignment, a delayed pickup after cancellation, a competing local
Building transition through each relevant method and process, a released
request, forged identities, direct local access and a revoked mapping. Verify
each source changes only its own request and that request copies remain
read-only. Include unrelated titles and likely repeats as controls, including
matching IDs across sources. Do not claim end-to-end verification until these
checks run on the actual selected implementation.
