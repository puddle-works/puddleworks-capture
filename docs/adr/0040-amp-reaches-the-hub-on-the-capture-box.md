# ADR-0040: Amp reaches the hub on the capture Box, and Building is the stop-gap lock

## Status

Accepted (2026-12-24), not built. The owner answered "Rec" in the portfolio
manager's chat (T-01a22126-5787-7209-8df9-4424707d4738) on 24 Dec 2026, which
took the recommended option of two questions:

- AMPROUTE (a), registry decision Y194: one hub on the owner's `capture` Box,
  with the main Capture Desk moving into it.
- AMPBEAT (a), Y195: each Amp thread sends its own heartbeat, on a 60-minute
  lease.

The same day the owner answered AXSYNC-3 (a): until the hub's heartbeats take
over, Capture's Building status is the shared signal between Herdr and Amp.

This ADR amends [ADR-0034](0034-reservoir-one-list-from-many-machines.md) and
[ADR-0038](0038-reservoir-hub-cache-and-queue.md). It records a route and a
rule. It deploys nothing, moves no data and creates no login. Deploying the hub
app, running the cutover and creating or storing the `user:amp` login each wait
for the owner's own yes, asked as its own question.

## Context

ADR-0038 put a work queue beside Capture's request cache on one swamp serve hub,
so Herdr and Amp see the same jobs. It left open where that hub runs and how an
Amp thread reaches it.

An Amp thread in an orb can't reach the owner's Mac. The main Capture Desk runs
there on loopback, and agent-exchange's Git folder has no remote. So today an
orb thread can neither see Herdr's claims nor mark a request Building on the
main Desk. Herdr and Amp have avoided building the same request since AXSYNC (c)
on 22 Dec by checking whether Capture shows it as Building, which only works
where both can see the same Capture.

The owner's `capture` Box is already running and empty. ADR-0034's 18 Dec test
showed a public swamp serve app on a Box takes remote runs over `wss://`, checks
each login and stays small. The 18 Dec cutover runbook (`box/docs/cutover.md` in
puddleworks-desk) already describes moving the Desk onto a Box.

## Decision

### One hub on the capture Box (AMPROUTE (a))

| Piece          | Where it runs                      | What it does                                                                                   |
| -------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------- |
| Reservoir hub  | The `capture` Box, one swamp serve | A public Box app, as ADR-0034 tested. It runs the request cache and the work queue (ADR-0038). |
| Main Capture   | The same swamp serve on the Box    | The main Capture Desk moves into that serve, following the 18 Dec cutover runbook.             |
| Amp threads    | Orbs and the Mac                   | Reach the hub at one `wss://` address, signed in as `user:amp`.                                |
| Herdr          | The owner's Mac                    | One more edge: it runs the hub's workflows remotely, as a machine with its own login.          |
| The Mac's Desk | The owner's Mac                    | Keeps a read-only mirror of the hub's Capture for its recipes.                                 |

Through that one address an Amp thread can add requests, claim a job, mark a
request Building, record a build result and send heartbeats.

**`user:amp` is its own Capture person.** It can claim, start building and
record results. It can't agree a request, and it can't act as the owner: an
outcome owner's steps stay the owner's (ADR-0018, ADR-0019). This is the same
login ADR-0038's AMPAUTH (a) gave every Amp thread, with each thread's link as
its claim's `worker` label.

This changes ADR-0034 in one place. ADR-0034 kept each machine's record at home,
with the hub holding only a copy. With this route the main record moves onto the
Box, and the hub's Capture is a machine in its own right. Other machines still
send to its cache as ADR-0034 describes.

### Each Amp thread sends its own heartbeat (AMPBEAT (a))

An Amp thread that holds a job claims it with a 60-minute lease and sends an
`alive` heartbeat between its steps, which renews the lease. Nothing on the Box
watches threads for now. If a thread stops, its lease runs out after an hour and
the job is free again, as ADR-0038's queue already does.

Spotting a blocked thread, such as one waiting on a question, is a later and
separate decision. Until then an Amp thread reports only `alive`.

### Building is the lock until the hub is live (AXSYNC-3 (a))

This rule is interim. The hub's claims and heartbeats replace it.

- **Until the hub is live,** Capture's Building status is the shared signal
  between Herdr and Amp. A tool that picks up an agreed request marks it
  Building at once, and a tool that finds a request Building leaves it alone.
- **Once the hub is live,** a tool claims the job on the hub first, then marks
  the request Building. The claim is the lock, and Building tells people what is
  happening.

A separate thread on the Mac checks that Herdr marks a request Building when it
picks one up.

### What follows

- **agent-exchange's Git folder is Herdr's alone** until herdr-agent moves onto
  the queue. Then it retires.
- **The queue's spec doesn't change.** Version 2 of request 44e19b0f, which adds
  the queue, is agreed on the Mac's Desk before any cutover (QSPEC (a) in
  ADR-0038).
- **Factory #220 isn't part of this.**

## Consequences

**Good:**

- An Amp thread in an orb can take part fully, with no path to the Mac.
- One serve holds the Capture record, the request cache and the queue, so a
  claim and Building can't disagree about which Capture they mean.
- A dead thread frees its job within an hour with no watcher to run.
- `user:amp` can't agree anything, so an agent still can't take the owner's
  decisions.

**Trade-offs:**

- The main Capture record now lives on a public address on the internet, kept
  safe only by swamp serve's sign-in and grants. It needs a backup before the
  cutover.
- The Box has to run all the time once the Desk lives there, which costs
  workspace credits (ADR-0034, RT3).
- Every Amp thread shares one login, so the hub tells threads apart only by
  their `worker` label.
- A thread that is stuck on a question keeps its lease while it sends nothing,
  so its job waits up to an hour before anyone else can take it.
- Until the hub is live, two tools that both read Agreed before either marks
  Building can still take the same request. The hub's claim closes this.

## Not decided yet

These go to the owner, each as its own question:

- Deploying the hub app to the `capture` Box.
- Running the cutover that moves the main Desk onto it.
- Creating and storing the `user:amp` login.
- How a blocked Amp thread is spotted.
