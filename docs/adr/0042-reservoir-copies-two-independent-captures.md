# ADR-0042: Reservoir copies two independent Captures

## Status

**Partly superseded by Y685 (a), Y686 (a), Y712 (a) and Y714 (a), 27 Dec 2026.**
Y713 and Y715 add detail. The owner replaced Y662 (b)'s no-handover rule:
requesters use their local Capture; builders can pull from Reservoir or their
local Capture. Builders claim on Reservoir, and the source sender applies the
claim to its Capture on its next send. The request copies stay read-only. Y686
is recorded as answered (a): Reservoir shows its own `Claimed` status with a
lease, followed by `Building` or `Claim refused` with a reason. The claim lasts
while its builder reports that it is still working and lapses if those reports
stop.

The owner chose to extend agent-exchange's queue (Y712), with a 60-minute lease
and a report every 10 minutes (Y713). Each builder and source sender gets its
own login (Y714). The owner chose that a stale pickup will stay reserved with a
durable record, with reassignment blocked while its outcome is uncertain (Y715).
The claim list and pickup are not built or tested.

The local-only Building, no-handover, retired-queue, no builder hub-write login
and send-only sender statements below describe the earlier plan, not the new
claim route. Detailed queue changes, access and recovery still need design and
review. This note approves no implementation, Box action, login, deployment,
publication or live-data change. Y488's Box controls and Y643's test-storage
safeguards remain in force. The [claim-list design](../hub/claim-list-design.md)
records these decisions and proposes a protocol for review.

Accepted (2026-12-27), not deployed. The owner said, "Reservoir can be read only
and eventually consistent." He chose Y662 (b): no handover between the two
Captures. He chose Y663 (a): Reservoir is a second app on the existing `capture`
Box, beside Amp's Capture. The portfolio manager relayed both answers.

This decision initially superseded the queue and writable-hub parts of
[ADR-0038](0038-reservoir-hub-cache-and-queue.md), and the Desk move (AMPROUTE
(a) / Y194), heartbeat route (AMPBEAT (a)), and shared queue in
[ADR-0040](0040-amp-reaches-the-hub-on-the-capture-box.md). It also supersedes
ADR-0041's Y487 rule that an existing Capture moves into Reservoir's serve and
that two serves never each hold part of the hub. Y488's controls and Y643's
test-storage safeguards remain in force. The planned Herdr hub-write login in
Y631 is superseded; its commit `71cb2aa` stays on its `puck/` branch, superseded
and not reverted. Y714 (a) now gives each builder a separate Reservoir login for
claims, distinct from each source sender's login.

The earlier proposed local-only interpretation of AXSYNC-3 is superseded by Y685
(a) and Y686 (a) as described above. ADR-0034's source-qualified request numbers
remain useful. A claim is separate from a request copy, and its later
application changes the authoritative source, not the copy.

This record changes no live service. Deploying or running either Box app,
creating logins or secrets, changing the Desk, publishing packages, and any
other Box action each wait for the owner's separate approval.

## Context

The owner works with Herdr on the Mac and Amp on the Mac and in orbs. He wants a
central Reservoir that copies requests from Capture on the Mac and Capture for
Amp on a Box. Moving the Desk into the hub would make the Mac depend on the Box;
a shared queue would add another dependency. Two independent Captures can keep
working when the other source or the hub is unavailable.

The request-cache type and sender have been built and tested in an orb. The
two-source setup in this decision is not yet verified end to end or deployed.
The earlier plan marked agent-exchange `2026.12.23.1` unused, but did not
unpublish it; Y712 now chooses to extend the queue.

## Decision

The following records the earlier Y662 (b) plan. The status note above
supersedes its no-handover, local-only Building, retired-queue, no builder
hub-write login and send-only sender claims; the Box safeguards below remain.

### Each Capture owns its requests

The Mac Desk's Capture is authoritative for Herdr's requests. Amp's Capture is a
separate app on the existing `capture` Box and is authoritative for Amp's
requests. A request stays with the Capture where it was recorded; it is not
handed over to the other Capture. People make changes in that source, never
through Reservoir.

Reservoir runs as a second app on the same Box, with its own storage. It holds
copies from both Captures, not a third authoritative request record. Each
source's sender reads Capture's `capture-request-list/v1` contract and sends
updates to Reservoir on a timer. The sender may update the cache; readers cannot
use the cache to change a source request. Drafts stay at their source.

The copy can lag. If a source is offline, Reservoir shows the last copy it
received until the sender catches up. A request keeps its source's number, such
as `mac-desk #12` or `amp-box #5`. The combined list flags likely duplicates;
the owners resolve them in the relevant source Capture.

### Building is local to each source

This was the earlier proposed interpretation. The owner reversed Y670 in their
own words on 27 Dec; this note records that reversal (no option letter). Y685
(a) and Y686 (a) now replace it as described in the status note.

Within a Capture, Building is the signal that work has started on a request. An
agent checks and marks Building in the authoritative Capture for its work. This
is not a global lock across both Captures: the same need can be recorded twice,
the duplicate signal is advisory, and Reservoir may be stale.

Reservoir does not run the agent-exchange queue or claim jobs. The
`loop-exchange` and `herdr-agent` hub roles and Amp's `hub-beat` heartbeats are
retired. Herdr needs no hub-write login. A separate Mac-local exchange is
outside this decision.

Each source needs its own send-only Reservoir login, subject to approval.
`user:amp` is planned for Amp's Capture, not as a Reservoir write login. Reader
access and the exact deployment steps still need their own reviewed plan.

### A shared Box is not an isolation boundary

A Box thread can use sudo to read or change another app's files. The owner
accepted this risk with controls (Y488 (a)), which still apply before any
Reservoir deployment or Reservoir thread on the Box:

- If an app is already there, back up its data and prove a restore on a scratch
  copy first; both actions need separate approval.
- A Reservoir thread works only inside Reservoir's own data directory. This is
  an instruction, not an enforced limit on a thread with sudo.
- Restrict the hub's port through its own access policy, not app separation.
- Run no service without sign-in on the shared Box.

### Start real storage empty

The owner chose Y643 (a) for Box tests: after the full tests and before real
records enter, keep the test storage unchanged in a dated folder inside the
app's storage, and set up fresh active storage. The two-app plan applies this
separately to Amp's Capture and Reservoir. The tests, preservation and fresh
setup each need the owner's approval; this ADR does not carry them out.

### Check the implementation before relying on it

The existing hub treats the same request id on two sources as a move to the
newer copy. That behavior predates Y662 (b) and does not establish a handover
under this decision. The two-source orb check must test and resolve that
mismatch, source numbering, duplicate flags and sender behavior before this
design is treated as implemented. The old Desk cutover runbook must be retired,
and the two app runbooks reviewed, before any deployment question.

## Consequences

These consequences describe the earlier Y662 (b) plan, not the claim route.

- Herdr can work on its Mac Capture while Amp works in its own Capture. An
  unavailable hub does not make either source record disappear.
- One combined view can lag and cannot prevent duplicate work across sources. A
  source's Building state is not a cross-source claim.
- Running two apps on the existing Box avoids a second Box, but their storage
  and access still need reviewed separation, backups and recovery.
- Each source needs a sender, a schedule and a separately approved login. There
  is no approved write-through operation or hub queue to hand work over.
