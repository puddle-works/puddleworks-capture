# ADR-0034: Reservoir: one list of requests from many machines

## Status

Accepted (2026-12-18), not built. The owner named the phase Reservoir and
answered its nine questions (AG1 to AG9) on 18 Dec 2026, through his portfolio
manager: 1a 2c 3a 4a 5a 6a 7a 8a 9a. He took every recommendation except AG2,
where he chose an Amp Box over a separate server. AG2 (c) was held until a test
Box showed it could run the hub. **That test passed on 18 Dec 2026** on the
b1.tiny Box `<owner>/reservoir-test` (see
[Running the hub on a Box](#running-the-hub-on-a-box)), except device sign-in,
which is checked when the real hub is deployed (the owner, RT1 (b)). Whether the
Box runs all the time is decided once the hub is built and the workspace has
more credits (RT3 (a)).

On 11 Dec the owner also decided that Reservoir doesn't use agent-exchange in
either direction.

**Amended by [ADR-0038](0038-reservoir-hub-cache-and-queue.md) on 23 Dec 2026.**
The owner reversed the 11 Dec ruling: the hub also runs agent-exchange's work
queue, as a separate piece beside the request cache. So the hub as a whole is no
longer read only, though requests on it still are, as AG6 says.

**Amended by [ADR-0040](0040-amp-reaches-the-hub-on-the-capture-box.md) on 24
Dec 2026.** The hub runs on the owner's `capture` Box, and the main Capture Desk
moves into the same serve, so the main record no longer stays on the Mac. Amp
threads reach it at one `wss://` address. Nothing is deployed yet.

The plan this records is the "Capture Reservoir plan" artifact in the Amp thread
that drafted it (T-01a26364-f3ae-7769-b389-02b0528881fb).

## Context

Each machine that runs Capture has its own record: its own people list, its own
requests and its own numbering. The owner's live record is on his desk
([ADR-003](ADR-003-capture-swamp-extension.md), note of 9 Nov). The owner wants
several machines, his own and other teams', each to run Capture, with their
requests in one combined list on a swamp serve somewhere.

Four decisions shape how:

- Capture, Factory and Distribution share only versioned file contracts, and
  each runs alone ([ADR-001](ADR-001-three-separate-apps.md)).
- Capture is a swamp extension whose record is swamp data
  ([ADR-003](ADR-003-capture-swamp-extension.md)).
- Readers go through Capture's methods and a published read contract, never its
  stored data ([ADR-0016](0016-reads-go-through-the-methods.md),
  [ADR-0027](0027-one-capture-teams-grow-into.md) CX6).
- What any Capture could use stays in Capture
  ([ADR-0027](0027-one-capture-teams-grow-into.md), "The rule").

Three other ways were considered and not chosen. A shared S3 datastore with
swamp namespaces needs the least new code, but namespaces have no access
control, so every machine's drafts would be readable by all, and the hub would
read stored data. Dropping files in a shared bucket needs bucket credentials on
every machine and a second way to prove which machine wrote what. agent-exchange
was considered because the owner asked whether its Git handoffs could carry
messages both ways. A handoff fits a one-off step better than a list that
changes often, and the exchange has no remote, no signed commits and no access
control within the repository. Swamp serve already gives each machine and person
a login it can check.

## Decision

| Question | About                            | The owner's answer                                                              |
| -------- | -------------------------------- | ------------------------------------------------------------------------------- |
| AG1      | Where the record lives           | (a) Each machine keeps its own; the hub holds a read-only copy                  |
| AG2      | Where the hub's swamp serve runs | (c) An Amp Box, subject to a test Box                                           |
| AG3      | How machines send                | (a) Each machine runs the hub's `receive` workflow remotely, as itself          |
| AG4      | What each machine shares         | (a) Every request once submitted; drafts stay home                              |
| AG5      | Who sees what on the hub         | (a) Everyone let into the hub sees every shared request                         |
| AG6      | Acting from the hub              | (a) Read only for now; the next phase queues steps for each machine's next send |
| AG7      | Request numbers                  | (a) Machine name and its own number, such as "mac-desk #12"                     |
| AG8      | One need raised on two machines  | (a) The hub flags likely repeats; owners close them at home                     |
| AG9      | Where the hub code lives         | (a) In `@puddleworks/capture`, as a new type                                    |

### How a request reaches the hub

1. Capture writes its request list in the read contract ADR-0027 decided (CX6),
   which isn't built yet. For each request it gives the id, number, title,
   status, when it changed, the agreed version and the people with their roles.
   It takes `changedSince`, and gains a scope for "every request this machine
   shares", which is every request except drafts (AG4).
2. A sender on each machine runs every few minutes. It reads that list and runs
   the hub's `receive` workflow on the hub's swamp serve with what changed,
   signed in with the machine's own server token. The machine opens no port.
3. `receive` keeps the latest copy of each request, keyed on machine and request
   id. It takes the machine's name from the run's own login (`run.initiatedBy`),
   never from an input, and refuses a request sent for another machine. It
   changes nothing on any machine.
4. People sign in to the hub and see one list in the Capture app, built from the
   same page components, with a machine column and filter. Each request shows
   the machine to act on it from, and its number there (AG7).

A machine that is off catches up on its next send, because it sends everything
changed since the hub last acknowledged it. A send that arrives twice changes
nothing.

### What the hub knows about people

Each machine signs in as itself, and the hub grants a machine `run` on `receive`
and nothing else. People are matched across machines by email: the same email on
two machines is one person on the hub. On each machine `as` is still a claim
([ADR-003](ADR-003-capture-swamp-extension.md)), so the hub trusts each
machine's account of who did what and shows which machine recorded it. People
sign in to the hub with swamp-club, and everyone let in sees every shared
request (AG5), as everyone who can open the Capture app does today.

### Repeats

The hub keeps one row per machine and request id. A request moved between
machines with `export_snapshot` and `import` keeps its id, so the hub moves its
row. A need raised on two machines is flagged as a likely repeat with the word
rule `find_similar` uses
([ADR-0033](0033-gather-requesters-instead-of-repeats.md)): two title or phrase
words in common, and half of the shorter side's. The owners close it, or add a
requester, on their own machine (AG8).

### Running the hub on a Box

The hub is a public Box app whose access control is swamp serve's own: server
tokens for machines and swamp-club sign-in for people. A private Box app lets in
only a browser signed in to Amp as the Box's owner or a workspace member. The
only way in without a browser is `amp boxes sign-in`, a 10-minute session that
is never renewed and belongs to an Amp account, so a machine can't send through
it on a timer. A public app gets no Amp identity on its requests, so swamp serve
does all of the checking.

On the Box, the hub's swamp repository and `SWAMP_HOME` live in the app's data
directory, the only place an app may write that survives deploys. The release
ships a pinned swamp binary, checked against its published checksum. The
swamp-club key that serve needs (`serve:*` scope) is a Box secret.

### What was tested on 18 Dec 2026

With swamp 20261218.161037.0, on a Linux orb, against a local swamp serve in
token mode with server tokens for two machines:

- **A remote run reports the machine's login.** The hub's workflow read
  `run.initiatedBy` as `user:studio` for a run sent with studio's token, and
  `user:mac-desk` for mac-desk's. A machine with `run` on `workflow:receive`
  needed no grant on the behavior the workflow runs. A login without the grant
  was refused: "user:outsider does not have 'run' on workflow:receive". A run
  with no token failed authentication.
- **Input size isn't a limit at Capture's scale.** Payloads of 100 KB, 1 MB, 5
  MB and 20 MB, passed with `--stdin`, each arrived whole, in 1.0, 1.1, 1.7 and
  4.4 seconds. A list entry is a few short fields per request, so even a first
  send of every shared request should be far smaller.
- **A machine without serve has no swamp timer.** A workflow's
  `trigger.schedule` fires only under swamp serve. On a machine without serve,
  the operating system's scheduler (launchd on a Mac, cron or a systemd timer on
  Linux) runs the sender, as Dredge's desk timers do today.
- **serve works behind a front door like a Box's.** Through a proxy that
  forwarded HTTP and WebSocket upgrades to serve on loopback, with a public
  `Host` and `X-Forwarded-*` headers, a remote run succeeded and reported its
  login.
- **serve listens off loopback only with its own TLS certificate:**
  "Off-loopback binding requires TLS — provide --cert-file and --key-file, or
  bind to 127.0.0.1".

Then on the b1.tiny Box `<owner>/reservoir-test`, started for two hours, with
the throwaway hub on branch `puck/reservoir-box-test` (commit 94877d9). serve
ran in OAuth mode with swamp-club sign-in, a puddleworks collective key with
`serve:*` and `oauth:manage` as a deployment secret, and `<owner>` as admin:

- **The Box reaches serve on loopback.** serve listened on 127.0.0.1 at `$PORT`
  with `--trust-proxy --trusted-hosts <host>`, and onamp.dev provided HTTPS and
  carried WebSocket upgrades to it. serve needs no certificate of its own. A
  remote run over `wss://` took about 1 second, and a 5 MB input 3 seconds.
- **Machine tokens work alongside swamp-club sign-in.** An admin minted server
  tokens on the hub. mac-desk and studio each succeeded sending as themselves.
  mac-desk naming studio failed the hub's check that the machine is the run's
  own login, and a login with no grant was refused.
- **Idle connections aren't a problem.** serve pings every 15 seconds. A client
  that answers stayed connected for over 7 minutes, and one that doesn't is
  dropped after 30 seconds by serve, not by onamp.dev. One answering connection
  dropped without warning at 82 seconds; it didn't happen again, and a sender
  opens a short connection for each send anyway.
- **2 GB is plenty.** serve peaked at 287 MB and settled at 171 MB, with no
  restarts. The whole Box used 701 MB of 1,959 MB.
- **Device sign-in reached swamp-club's code**, but wasn't completed, because
  that needs a person to approve the code. It is checked when the real hub is
  deployed.
- **A refused sign-in looks like an outage.** A run with no token, or a wrong
  one, gets HTTP 502 from onamp.dev, though serve's log shows it refused the
  sign-in ("WebSocket auth rejected: no token provided"). The swamp CLI then
  retries for 120 seconds and says serve was still unavailable. Machines always
  send with a token, so this only misleads someone setting up: a 502 with
  serve's `/ready` answering 200 means check the token.

The test Box stopped by itself after two hours, at about $0.05 at the published
rate. Which balance paid for that test has not been verified.

## Consequences

**Good:**

- Every machine still runs alone. The hub is only a view, and losing it loses no
  request.
- The hub reads only a published contract under a checked machine login, so
  ADR-001 and CX6 hold, and no machine can write another's requests.
- No machine opens a port, and drafts never leave the machine they were raised
  on.
- The hub code is one more type in Capture, released with it.

**Trade-offs:**

- The hub is read only until the next phase, so people go to a request's own
  machine to act on it.
- The hub is a public address on the internet, kept safe only by swamp serve's
  sign-in and grants. A Box costs $18 (`b1.tiny`) or $30 (`b1.small`) per 30
  days of continuous running, at the published rates.
- Every machine needs a server token kept safe, and a timer set up outside swamp
  where it has no serve.
- The hub trusts each machine's account of who did what, because `as` is a claim
  on each machine.
- A person who uses two emails on two machines shows as two people.
- Word matching misses a repeat asked in different words, and flags some that
  aren't.
- The read contract (CX6) has to be built first, and kept compatible with every
  machine's Capture release.

### Who pays for a Box

[Amp's Box pricing](https://ampcode.com/docs/boxes#sizes-and-pricing) says a
workspace Box is paid by workspace credits, never a member's tier or personal
credits. A personal Box is paid by the workspace if its owner belonged to one
when it was created, or by personal credits otherwise. If the owner leaves or
is removed from that workspace, personal credits pay from then on. The same page
says a Box paid for by a person on a paid tier draws included orb usage first,
then included agent usage and credits.

The owner's usage report for 26 Dec 2026, 11:50–12:51 UTC, showed both the
personal `capture` and `portfolio-manager` Boxes drawing from the owner's
included orb hours. That observation does not establish which balance will pay
for future runtime after those hours run out, or reconcile every case in the
pricing rules. Check the Box's current payer and usage before committing to
ongoing cost.
