# ADR-0041: Reservoir runs as its own app on the capture Box, keeping one hub

## Status

Accepted (2026-12-26), amended 2026-12-27 by Y643 (a), not built. The owner
answered these questions in the portfolio manager's chat
(T-01a22126-5787-7209-8df9-4424707d4738); the first two were confirmed as
registry decision Y543 (a):

- DD-Q1 (a), Y487: if the Box's first app already holds a Capture record or a
  queue, they move into Reservoir's serve under a reviewed cutover, keeping
  ADR-0040's single hub.
- DD-Q2 (a), Y488: the risk that a Box thread with sudo could read or delete the
  first app's Capture records is accepted, with the controls below.
- Y643 (a), 27 Dec 2026: after the full Box tests and before any real records
  enter the hub, keep the test data unchanged in a dated folder and set up fresh
  storage.

This ADR builds on [ADR-0040](0040-amp-reaches-the-hub-on-the-capture-box.md)
and does not change its decisions. Its Context says how it reads ADR-0040's
"already running and empty". It deploys nothing, starts or pays for no Box,
creates no credential and moves no data. Each of those still waits for the
owner's own yes, asked as its own question.

## Context

ADR-0040 puts one swamp serve on the owner's `capture` Box, holding Capture, the
request cache and the work queue. The
[second-app data design](../hub/second-app-data-design.md) proposes running
Reservoir as its own app on that Box, with its own data folder, beside any app
already there.

ADR-0040 describes the Box as "already running and empty" (line 47), as it was
understood on 24 Dec. Nobody has checked the Box since, and nobody has inspected
whether an app is deployed on it or what that app holds. This ADR doesn't
replace ADR-0040's description with a new observation. It plans for both cases.
Here the "first app" means whatever app, if any, is already deployed on the Box.
If the Box is still empty, Reservoir is its only app: there is nothing to move,
and the first app's backup in the controls below isn't needed.

That route left two questions. First, if an existing app already holds a Capture
record or a queue, two serves would each hold part of what ADR-0040 puts in one,
and a claim and Building could then disagree about which Capture they mean.
Second, Amp's Box documentation says each app runs as its own Linux user, but
that this is not a security boundary: a thread on the Box runs with sudo and
could read or delete any app's files.

The other choices were to keep two serves and amend ADR-0040, to give Reservoir
its own Box at about $18 per 30 days more, or not to run Reservoir on a Box yet,
which leaves Amp threads in orbs with no hub to reach.

The full Box tests leave made-up records that Capture and the queue cannot
delete, and importing beside them can renumber requests. Instead of keeping
writing tests off the Box or importing beside test records, the owner chose to
retain the tested storage separately and prepare a fresh destination (Y643 (a)).

## Decision

**Reservoir runs as its own app on the `capture` Box, with its own data folder,
and stays the one hub.**

- **One hub, even if the first app holds records (Y487 (a)).** If the existing
  app already holds a Capture record or a queue, they move into Reservoir's
  serve under a reviewed cutover, with its own backup, writer freeze and the
  owner's approval. Two serves never each hold part of the hub.
- **The Box-thread risk is accepted with controls (Y488 (a)).** Before any
  Reservoir deploy, and before any Reservoir thread runs on the Box, the first
  app's data folder is backed up and a restore of it is proven on a scratch
  copy. A Reservoir thread works only inside Reservoir's own folder. The hub's
  port is restricted by its own access policy, not by app separation. No service
  without sign-in runs on the shared Box.
- **Keep the Box test data apart (Y643 (a)).** After the full tests, before any
  real records enter, preserve the test storage unchanged in a dated folder
  inside Reservoir's data directory and set up fresh active storage. The
  [data design](../hub/second-app-data-design.md) and the separately drafted
  deployment runbook define the proposed controls. This decision does not
  approve a Box run, deploy, fresh setup or credential.

## Consequences

**Good:**

- No new Box: both apps share the existing Box's running cost, about $0.60 per
  running day, or $18 per 30 days, at the `b1.tiny` size last reported.
- ADR-0040's single hub stands, so a claim and Building always mean the same
  Capture.
- A Box thread's mistake is recoverable from a proven backup.

**Trade-offs:**

- The controls reduce the risk but can't prevent it: a Box thread with sudo can
  still read or delete the first app's records. Staying in Reservoir's folder is
  an instruction to the thread, not an enforced limit.
- If the first app holds records, the hub can't go live until a reviewed cutover
  moves them, which needs its own plan and approval.
- The backup and restore proof comes before any deploy, so it delays the first
  deploy.
- Setting up fresh storage needs another reviewed release, a separate deploy
  approval and downtime. The dated test copy stays on the Box and in backups;
  removing it later needs its own decision and cannot be undone.

## Not decided yet

These go to the owner, each as its own question:

- Inspecting the existing Box app and its data.
- Backing up the first app's data and testing its restore.
- Deploying Reservoir, and starting or paying for the Box.
- Running Box tests, setting up fresh storage and deploying its identity-bound
  release.
- Rehearsing the proposed protection on a disposable Box app, and separately
  creating its administrative OS identity and changing the data-root owner with
  sudo, with a reviewed undo.
- Creating any credential.
- Running a cutover that moves live records.
