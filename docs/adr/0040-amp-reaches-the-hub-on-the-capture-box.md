# ADR-0040: Amp reaches the hub on the capture Box, and Building is the stop-gap lock

## Status

Accepted (2026-12-24), partly built. The owner answered "Rec" in the portfolio
manager's chat (T-01a22126-5787-7209-8df9-4424707d4738) on 24 Dec 2026, which
took the recommended option of two questions:

- AMPROUTE (a), registry decision Y194: one hub on the owner's `capture` Box,
  with the main Capture Desk moving into it.
- AMPBEAT (a), Y195: each Amp thread sends its own heartbeat, on a 60-minute
  lease.

The same day the owner answered AXSYNC-3 (a): until the hub's heartbeats take
over, Capture's Building status is the shared signal between Herdr and Amp. On
27 Dec the owner chose Y631 (a): Herdr has its own login for Capture steps,
separate from the Mac's request sender.

This ADR amends [ADR-0034](0034-reservoir-one-list-from-many-machines.md) and
[ADR-0038](0038-reservoir-hub-cache-and-queue.md). It records a route and a
rule. It deploys nothing, moves no data, creates no login, changes no Desk pin
and publishes nothing. The owner's own yes is needed separately for deploying
the hub app, running the cutover that moves the Desk's data, creating or storing
the `user:amp` or Herdr login, adding Herdr's builder person to the hub's
Capture data, deploying its grants, changing the Mac Desk's pinned versions, and
publishing a release.

What is built: Capture's hub type (`@puddleworks/capture/hub`) with its
`capture-hub-receive` and `capture-hub-list` workflows, `list_requests`
`scope=shared`, and the sender script `docs/hub/send.sh`, all tested only in an
orb. The sender script is not part of the installed package, because swamp
packages no shell scripts: people copy it from the Capture source repository
into the repository that holds their Capture and make it executable. The
Amp-thread heartbeat is built in amp-thread-control's `skills/hub-beat` and not
yet released.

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

**Herdr and the Mac's sender use separate logins.** Herdr's login can take
Capture steps as its own builder person, and use the work queue. The sender's
login can only send requests to the cache and read the cache data it needs for
its answer. The proposed [port access policy](../hub/port-access-policy.md)
names the grants and checks. Creating Herdr's login, adding its builder person
to the hub's Capture data and deploying those grants each need the owner's
separate approval.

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

### Who may read every shared request (HUB-D1 (a), narrowed to builders)

A machine's sender reads `list_requests` with `scope=shared`: every request
except drafts, each with its people and their roles. The portfolio manager took
HUB-D1 (a) for the owner on 24 Dec 2026, under AUTO-REC. Option (a) as asked let
any account in the people list ask for it. The access decision here narrows that
to builders, to match the read rule Capture already has. It is still (a): no new
flag or account. Option (b) would have added a sender flag.

- **Only a builder in the people list may ask for it.** Capture already lets a
  builder read any request that isn't a draft, one at a time (`canRead`), and
  lets everyone who can open the app see every request. `scope=shared` gives a
  builder that same set in one list, so it adds no reader who couldn't read each
  request already. Anyone else is refused.
- **Drafts never leave the machine** (AG4), whoever asks.
- **On the hub, everyone let in sees every shared request** (AG5). The hub's
  grants decide who is let in: each machine may run only `capture-hub-receive`,
  and people, or Amp's login, run `capture-hub-list`.

To narrow it later to one sender account per machine (HUB-D1 (b)), Capture would
add a person flag, such as `sender`, set with `update_person`, and
`scope=shared` would refuse anyone without it. The sender would then run as that
account. Nothing else changes: the list's format stays the same.

### How the sender and the Amp heartbeat work (HUB-D2 (a), HUB-D3 (a))

- **The sender is a short script** (`docs/hub/send.sh` in the Capture source
  repository, not in the installed package). People copy it into the repository
  that holds their Capture, make it executable, and run it from the operating
  system's timer as ADR-0034 says. It reads `scope=shared` changed since its
  last successful send, less a few minutes' overlap, and runs the hub's
  `capture-hub-receive` remotely with the machine's own server token. Once a
  day, and on the first send, it sends every shared request with `full`, so the
  hub marks any that left the list as gone. Its checkpoint moves only after the
  hub accepts a send.
- **The Amp-thread heartbeat lives in amp-thread-control**, the Amp edge, so the
  queue still knows nothing about Amp. A thread claims with a 60-minute lease
  and its own link as the worker, sends `alive` between steps, and closes the
  job when it is done.

### What the hub's cache trusts

- **Each machine's rows are its own.** A row is keyed on its machine and request
  id, and stored under a hash of the two, so one machine can't write or mark
  gone another machine's row, whatever `-`, `/` or other marks the names hold. A
  request's id must be 1 to 100 printable ASCII characters with no spaces, and
  the hub refuses a list with any other id. The hash reads the id as UTF-8,
  which turns every lone surrogate into the same replacement character, so ids
  such as `a\uD800` and `a\uDC00` would otherwise share one row (CAP-L5).
  Capture makes UUIDs, but `import` takes any id that isn't empty, so one
  imported request with a space, a non-ASCII character or more than 100
  characters in its id makes the hub refuse that machine's whole send, each time
  the request is in it, and so every full send. The refusal names the item by
  its place in the list and its request number, such as "Item 2 in the list
  (request #7)", so the request can be found on its machine. When every
  character of the id is printable ASCII, the refusal also shows the id, or for
  an id over 100 characters only its first 40 characters and its length.
  Otherwise it says the id isn't shown.
- **A request's id is the sender's word.** When two machines hold the same id,
  `list` shows the older copy as moved to the newer one (`movedTo`), as a move
  with `export_snapshot` and `import` does. So a machine that sends another
  machine's id with a newer time makes the other's row look moved to it. It
  hides nothing, since both rows stay listed, and it is accepted for now: the
  hub trusts its senders' ids, as it trusts their account of who did what
  (ADR-0034).
- **What a machine sends is bounded.** A list holds only Capture's own statuses
  and fields, at most 5,000 requests and 10 million characters of JSON; extra
  fields are dropped. The size cap is checked after swamp has parsed the list:
  `capture-hub-receive` takes `list` as an object, so swamp reads the sender's
  JSON first, and the hub then measures it written out again. An oversized list
  is still refused, but late, after swamp has read all of it, not before
  (CAP-L6). Taking `list` as a string would move the check earlier, but it needs
  a matching change to `send.sh` and a real swamp run to prove, so the input
  stays an object for now.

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
- A sender token alone cannot take Herdr's Capture steps or queue jobs, if the
  reviewed grants and group memberships keep the two logins separate.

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
- Creating and storing Herdr's separate login, adding its builder person to the
  hub's Capture data, and deploying its grants.
- Changing the Mac Desk's pinned versions to a release with this work.
- Publishing a Capture or amp-thread-control release with this work.
- How a blocked Amp thread is spotted.
