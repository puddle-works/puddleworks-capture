# ADR-0026: Each stand-in turn has its own timeout

## Status

Accepted (2026-12-03). The owner chose C1BC (c), a turn with its own timeout or
a renewed claim, and then (b): the timeout as a Capture setting.

A change is proposed (2026-12-10, issue #84), and is accepted when the owner
merges it. The owner first chose a claim of 1 hour plus 5 minutes, held to the
workflow's `maxWallClock` (CLM (a)). Swamp turned out not to stop a run at that
tag, and the Capture app can't give a run a deadline through serve. The owner
then chose CLM2 (a): the claim stays the turn's own limit plus 5 minutes, and a
stand-in agent must honour `wallTimeoutMs`. The changes are marked "Proposed
change" below.

## Context

When one person is both requester and builder, the Capture app brings in a
stand-in agent's turn after their steps. Only one turn runs on a request at a
time: the turn claims the request in `stand-in-lock-<id>` and frees it when it
ends. A run that dies never frees it, so the claim lapsed after 30 minutes.

But nothing stopped the turn at 30 minutes. The agent behavior,
`@mgreten/cli-agent`, lets an answer run for up to 60 minutes by default. A turn
still running could lose its claim, and a second turn could start on the same
request. The README said to set serve's `--max-run-duration` to 30 minutes, but
that caps every run on serve, and Dredge scoring runs for up to 250 minutes.

Renewing the claim while the turn runs isn't practical: the workflow waits on
the agent's step, and no step runs beside it to renew the claim.

## Decision

- **The requests behavior has a setting, `standInTurnMinutes`**: how long a turn
  the app brings in may run. It is 25 minutes unless set, and 1 to 55.
- `app_stand_in` passes it to the turn as `turnTimeoutMs`. The
  `@puddleworks/capture-stand-in` workflow passes that to the agent's
  `invokeAndParse` as `wallTimeoutMs`, so the agent is stopped then. Run by hand
  or from Slack, the workflow uses 25 minutes. (Since changed by issue #73, the
  owner's answer C73 (a), 9 Dec 2026: when the agent behavior has its own
  `wallTimeoutMs` setting and it is lower, the workflow passes that instead, so
  the lower of the two wins.)
- **The claim records when it lapses** (`until`): the turn's timeout plus 5
  minutes, so the agent has been stopped, and the run has ended, before another
  turn may start. Claims saved before this have no `until` and still lapse after
  30 minutes.
- Both workflows' `maxWallClock` tag becomes `1h`, the longest a turn and its
  steps can take. (Proposed change: swamp 20261124.144210.0 and
  20261209.004622.0 don't stop a run at this tag, so it only records the intent.
  A run tagged `10s` with a 30-second step ran to the end and succeeded.)
- (Proposed change, CLM2 (a).) The claim stays the turn's own limit plus 5
  minutes. A stand-in agent must stop at the `wallTimeoutMs` it is given; the
  README says so in the agent contract. `@mgreten/cli-agent` and
  `@puddleworks/agent-exchange` both do.
- The README no longer asks for serve's `--max-run-duration`.

## Consequences

**Good:**

- Two turns never overlap on a request, without any limit on other runs on
  serve, so Dredge is unaffected
- The limit can be changed per Capture behavior without editing a workflow

**Trade-offs:**

- The stand-in workflow assumes the agent behavior takes `wallTimeoutMs`, as
  `@mgreten/cli-agent` does. Another agent behavior must accept it too
- A turn longer than 55 minutes can't be allowed, because cli-agent's own limit
  is 60 minutes and the claim needs its margin
- Slack's turns use the workflow's 25 minutes, not `standInTurnMinutes`, since
  the Slack behavior has its own settings
- (Proposed change.) Nothing but the agent stops a turn. An agent that ignores
  `wallTimeoutMs` can still be running when its claim lapses, and a second turn
  can then start on the request
