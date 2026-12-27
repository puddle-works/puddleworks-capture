# ADR-0038: The Reservoir hub runs Capture's request cache and a separate work queue

## Status

**The queue and writable-hub decisions were initially superseded by
[ADR-0042](0042-reservoir-copies-two-independent-captures.md) on 27 Dec 2026.**
The existing request-cache type copies requests and does not run the
agent-exchange queue. Y685 (a) and Y686 (a) replace the proposed local-only
Building interpretation with a leased claim on Reservoir that the source applies
on its next send. The claim list is not built; Y712 (a) later chose to extend
the agent-exchange queue for claims. This record preserves the earlier plan.

Accepted (2026-12-23), partly built. The owner answered three questions on 23
Dec 2026, in his Puck thread (T-01a2a24b-f0a9-7684-808b-7cd991c77ed8), one at a
time:

- HUB-SHAPE (a): one swamp hub runs two independent pieces, agent-exchange's
  queue and Capture's request cache, with Herdr and Amp as pieces at the edges.
- HUB-UNPARK (b): Reservoir comes off its park fully, building included.
- HUB-NOW (b): before 26 Dec, in an orb, write this record, build the read
  contract, and build a test version of the queue on a local swamp hub.

This ADR amends [ADR-0034](0034-reservoir-one-list-from-many-machines.md) in two
places. It reverses the owner's 11 Dec ruling that Reservoir doesn't use
agent-exchange. And it changes what AG6 means for the hub as a whole: the hub no
longer holds only a read-only copy, because the queue on it is written to.
Requests on the hub stay read only, as AG6 says. Everything else in ADR-0034
stands.

**Amended by [ADR-0040](0040-amp-reaches-the-hub-on-the-capture-box.md) on 24
Dec 2026,** which sets where the hub runs, how Amp threads reach it and the
stop-gap lock until it is live.

What is built so far: Capture's read contracts `capture-request-list/v1` and
`capture-request/v1` (CX6 in [ADR-0027](0027-one-capture-teams-grow-into.md)). A
first version of the queue is built in agent-exchange (its ADR-0002) and
released in 2026.12.23.1, tested only against a local swamp serve in an orb. The
Capture hub type, the sender, loop-exchange and the edge pieces are not built.
Nothing runs on the Box, on the owner's Mac or anywhere that costs money until
the owner says so.

## Context

The owner works with agents in two tools: Herdr on his Mac, and Amp, both on the
Mac and in orbs. On 23 Dec he asked for the shared part to belong to neither:
"While the endpoints can be amp and herdr specific the central stuff should be
independent. Use swamp".

Three things stood in the way:

- **The work queue can't be reached from an orb.** agent-exchange keeps its
  handoffs in a Git folder on the Mac (`~/git/agent-exchange`) with no remote,
  and its own spec rules out adding one. An Amp thread in an orb can't see what
  Herdr has claimed.
- **The queue is tied to its tools.** The same agent-exchange behavior holds the
  handoff steps, the Capture and Factory wiring, and the code that starts Herdr
  agents. The 5 Dec split plan (the "Split agent-exchange" artifact) already
  planned to separate them into agent-exchange, loop-exchange and herdr-agent.
- **Capture status is the only lock today.** Since AXSYNC (c) on 22 Dec, Herdr
  and Amp avoid building the same request by checking whether Capture shows it
  as Building. A request that was picked up but not started still shows Agreed,
  so both could take it.

ADR-0034 had already planned a swamp serve hub on an Amp Box for Capture's
combined request list, and the 18 Dec tests showed serve can check each
machine's login. That hub is the natural place for a queue too.

## Decision

### One hub, two pieces that don't know about each other

Reservoir is one swamp serve. It runs two extension types side by side. They
share the serve and its sign-in, and nothing else.

| Piece         | Type                                | What it holds                                                     | Who writes to it                                 |
| ------------- | ----------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------ |
| Request cache | `@puddleworks/capture/hub`          | A read-only copy of every shared request, as ADR-0034 describes   | Each machine's sender, through `receive`         |
| Work queue    | `@puddleworks/agent-exchange/queue` | Jobs: open, claimed or closed, each with a lease and its liveness | Anything with a grant: Herdr, Amp, loop-exchange |

The queue knows nothing about Capture, Factory, Herdr or Amp. A job is a title,
a body, a few named values and a result. Which tool holds it is just a login and
a label.

Everything specific to one tool lives at the edges, on the machines:

| Edge piece         | Runs on                | What it does                                                                                                                     |
| ------------------ | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| loop-exchange      | A machine with Capture | Opens a job when a request is agreed, and records the build result in Capture once the job's holder closes it. Capture's wiring. |
| herdr-agent        | The owner's Mac        | Claims a job, starts a Herdr agent on it, and reports whether the agent is alive or stuck.                                       |
| amp-thread-control | The Mac or an orb      | The same for Amp threads (already published as 2026.12.22.8).                                                                    |
| Capture's sender   | Each Capture machine   | Sends changed requests to the cache (ADR-0034).                                                                                  |

Each edge piece signs in to the hub with its own server token, as ADR-0034's
machines do. Nothing on the hub reaches into a machine, and no machine opens a
port.

### How the queue works

A job moves from **open** to **claimed** to **closed**. These five methods move
it, and each is also a hub workflow, `@puddleworks/agent-exchange-queue-` and
the method's name:

- `open` adds a job to a named queue, such as `factory`. An opener can pass a
  key, such as `mac-desk/request-12-v2`, so that the same login opening the same
  thing twice gets the first job back.
- `claim` takes the oldest job that is free in that queue, or one named job. It
  hands back a claim id and a lease, 15 minutes unless the claimer asks for
  between 1 minute and a day.
- `heartbeat` renews the lease and records whether the agent is `alive` or
  `blocked`, with a short reason.
- `close` ends a job as `done` or `failed`, with a result. Only the current
  claim can close it. The opener, or the holder, can close it as `cancelled`.
- `list` shows the jobs in a queue, each with its state, its holder, when the
  lease runs out and its last liveness report.

**A lease that runs out frees the job.** If a holder stops sending heartbeats,
its lease ends and the job is free again. The next claim gets a new claim id, so
a late heartbeat or close from the old holder is refused. No timer is needed:
each method checks the leases when it runs.

**Liveness is reported by the edge, never fixed by the queue.** Capture request
#233 asks for checks that an agent is still alive and for agents stuck on a
question, such as Claude Code's folder-trust prompt, to be spotted. herdr-agent
reads its terminal and amp-thread-control reads the thread's state, and each
reports `blocked` with what it saw. The queue keeps and shows it. Nothing
answers the question or unblocks the agent; a person does. A blocked job keeps
its lease as long as heartbeats come in, so nobody else takes it meanwhile.

**Two tools can't claim the same job.** swamp runs one method at a time on each
behavior, holding a lock on its data. On 23 Dec, three runs sent at the same
moment through a local serve, each with its own login, finished one after
another at 3, 5 and 7 seconds, and none of their writes was lost.

**The holder is the login, not an input.** Each hub workflow passes
`run.initiatedBy` to the method as `by`. Logins get `run` on the queue
workflows, and `read` on the queue's data to fetch their answers, but not `run`
on the queue's behavior, so they can't call the methods directly with another
name. In the same 23 Dec test, a login with only the workflow grant was refused
when it called the test's scratch behavior directly: "Access denied: user:a does
not have 'run' on model:counter". The claimer can add a free-text `worker`
label, such as a Herdr terminal or an Amp thread link, to say which of its
agents holds the job.

### What stays as it is

- **The Git exchange keeps working.** `@puddleworks/agent-exchange` keeps its
  Git behavior, its recipes and `handAndStartLead` until loop-exchange and
  herdr-agent take them over, as the 5 Dec split plan orders. The queue is a new
  type in the same package, so the Mac desk stays on its pinned version until
  the owner approves an update. Nightwire's Exchange panel and Factory's
  `/factory-build` still read the Git layout.
- **The request cache stays read only.** People still act on a request on its
  own machine. ADR-0034's next phase, where the hub queues a Capture step for a
  machine to run on its next send, can use the queue, but that isn't decided
  here.
- **Capture is reached only through its read contract.** loop-exchange and the
  sender read `capture-request-list/v1`, never Capture's stored data (ADR-001,
  ADR-0016).

### The read contract

`list_requests` writes `puddleworks.dev/capture-request-list/v1`, documented in
[`docs/contracts/`](../contracts/capture-request-list-v1.md) with its schema and
an example. Each request has its id, number, title, status, when it last
changed, its agreed version and when that was agreed (`agreedAt`).
`changedSince` leaves out requests that haven't changed since a given time.
`get_request` writes `puddleworks.dev/capture-request/v1`. This was built for
issue #92.

ADR-0034's sender also needs each request's people with their roles, and a scope
for "every request this machine shares". The contract gives only the reader's
own role (`yourRole`) and the outcome owner today. Both additions come with the
sender, not with this version of the contract.

## Consequences

**Good:**

- Herdr and Amp, on the Mac or in an orb, see one queue, and only one of them
  can hold a job at a time. This closes the gap AXSYNC (c) left.
- The queue is a separate piece with no Capture, Herdr or Amp code in it. A new
  tool needs only a new edge piece and a hub login.
- A stuck agent shows up on the hub with what it is waiting for, wherever it
  runs.
- The hub stays a swamp serve, as ADR-0034 tested, so sign-in, grants and the
  run log are swamp's.

**Trade-offs:**

- The hub now holds something people write to, not just a copy. Losing it loses
  the queue's open jobs and their history, though no Capture request. It needs a
  backup before it is relied on.
- The queue needs the hub to be up. When it isn't, nothing can be claimed; the
  Git exchange on the Mac still works for Herdr alone.
- Two ways to hand work exist until loop-exchange and herdr-agent move the Git
  behavior's jobs onto the queue.
- Every tool and machine needs its own server token kept safe, and each one's
  grants must be kept to the queue workflows.
- A lease that is too short frees a job whose agent is only slow; one that is
  too long keeps a dead agent's job. Each edge picks its lease and how often it
  sends heartbeats.

## Decided since

- **Amp's login (AMPAUTH (a), 23 Dec 2026).** Amp threads in orbs and on the Mac
  share one hub login, `user:amp`, kept as an Amp workspace secret, with each
  thread's link as the claim's `worker` label. It is created when the hub is
  deployed.
- **The queue's spec (QSPEC (a), 24 Dec 2026).** The queue needs its own spec
  version; the owner's HUB-SHAPE (a) answer is not its agreement. He first chose
  (b) on 23 Dec, then reopened it. Version 2 of request 44e19b0f, adding the
  queue, is drafted in agent-exchange and is proposed on the Mac's Capture Desk
  for the owner to agree from 26 Dec. agent-exchange's ADR-0002 records it.
- **Building is the lock for now (AXSYNC-3 (a), 24 Dec 2026).** Until the hub's
  heartbeats take over, Capture's Building status is the shared signal between
  Herdr and Amp. This is interim: once the hub is live, a tool claims the job on
  the hub first, then marks Building.
  [ADR-0040](0040-amp-reaches-the-hub-on-the-capture-box.md) records it.
- **Where the hub runs and how Amp reaches it (AMPROUTE (a) and AMPBEAT (a), 24
  Dec 2026).** One hub on the owner's `capture` Box, with the main Capture Desk
  moving into the same serve, and each Amp thread sending its own heartbeat on a
  60-minute lease. [ADR-0040](0040-amp-reaches-the-hub-on-the-capture-box.md)
  records it and amends this ADR. Deploying, the cutover and the `user:amp`
  login still each wait for the owner's yes.

## Not decided yet

These wait for the owner, and are asked in the hub build's report:

- When the Git exchange retires, and whether Nightwire's Exchange panel and
  Factory's `/factory-build` move to the queue first.
- When the hub is deployed to the `capture` Box (ADR-0040), and whether it runs
  all the time (ADR-0034, RT3).
