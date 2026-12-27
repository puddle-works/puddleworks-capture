# Reservoir claims: design for review

**Proposed design, not built or approved to run.** The owner chose Y685 (a):
requesters use their local Capture; builders can pull from Reservoir or their
local Capture. A builder records a claim on Reservoir, and the source sender
applies it in the source Capture on its next send. The request copies stay
read-only. Y686 is recorded as answered (a): Reservoir has its own `Claimed`
status with a lease, followed by `Building` or `Claim refused` with a reason.
The claim lasts while its builder reports that it is still working and lapses if
those reports stop. This document proposes how to achieve that, not a new owner
decision.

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
act. A shared sender identity must not impersonate an arbitrary builder. The
identity mapping and source permissions need their own reviewed design.

Retries and lost acknowledgements must not cause duplicate effects or let an
older claim apply after its lease has expired or another builder has taken it. A
check followed by a separate write can race with expiry or reassignment; the
implementation must establish how it prevents that race across Reservoir and the
source before it claims that guarantee. Until then this is an open design
constraint, not a property of the current sender. A source refusal or a
disconnected source must not be reported as `Building`.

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
grant either capability. Lease duration, renewal, expiry, cancellation,
recovery, the identity mapping and the exact data contract remain for review.

The existing `@puddleworks/agent-exchange/queue` has claims and leases, but its
open-job and holder model is not automatically a source pickup protocol. Its
use, extension or a different claim list remains undecided; the queue's own
specification and permissions must be checked before choosing. The current
request-cache grants only describe sending and reading copies, not claim pickup.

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
racing with reassignment. Verify each source changes only its own request and
that request copies remain read-only. Include unrelated titles and likely
repeats as controls, including matching IDs across sources. Do not claim
end-to-end verification until these checks run on the actual selected
implementation.
