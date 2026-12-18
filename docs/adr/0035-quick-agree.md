# ADR-0035: Quick Agree: an agent takes the owner's steps within limits

## Status

Proposed (2026-12-18). Merged as PR #149 and published in Capture 2026.12.18.3,
with the weekly triage (ADR-0036), and with Quick Agree switched off
(`quickAgreeMaxRisk` off) until Mark says to turn it on. Mark approved merging
and releasing it on 18 December 2026 ("1a"). Mark decided it on 18 December 2026
in his answers to the Capture backlog triage plan: "T1a T2c but with a limit of
100 a week T3b T4a T5c T6a T7a T8a", and then "Pause at 50".

## Context

Mark's desk held 364 drafts on 18 December 2026, nearly all raised by tools, and
about 140 more arrive each week. He can't read them all. Only the outcome owner
can submit, agree or withdraw a request, and a stand-in agent may only talk,
draft and propose ([ADR-0018](0018-stand-in-agents-for-one-person-requests.md)).
So an agent could help only by signing in as Mark, and its steps would look like
his. A withdrawn request couldn't be reopened.

Mark chose (T4 a) to let an agent agree on his behalf within limits he sets, and
to let Quick Agree's withdrawals be reopened, with both on the request's
history. He set the limits as low or medium risk, at most 100 agreed a week
(T2), pausing while 50 or more agreed requests wait to be built.

## Decision

- **An agent acts for one person.** `actsFor` on a person in the people list
  names whose steps they may take. It can't be a stand-in, act for itself, or
  act for someone not in the list.
- **`act_for`** takes one of the outcome owner's steps for them: `submit`,
  `agree` or `withdraw`, with the `rule` it followed. The step runs under the
  owner's own rules, then is recorded as the agent's, with `onBehalf` naming the
  owner, and the note "Quick Agree: <rule>". An agreement is still the owner's,
  so the outcome spec is the same as if they had agreed.
- **Capture checks the limits on agreeing**, from three behavior settings:
  `quickAgreeMaxRisk` (`off`, `low` or `medium`; `off` by default),
  `quickAgreePerWeek` (100) and `quickAgreePauseAt` (50). It also needs the spec
  to say its risk, and a reviewer's ready or minor revision verdict on the
  version up for agreement. High risk is never agreed this way.
- **`reopen`** undoes a withdrawal Quick Agree made, or a duplicate closing the
  weekly triage made ([ADR-0036](0036-weekly-triage.md)), back to the step the
  request was at. The owner or that agent can. A request a person closed stays
  closed.
- **The page** shows each such step as "<agent> for <owner>", with its note.

## Consequences

**Good:**

- Mark sets the limits in one place, and Capture refuses anything past them,
  whatever the agent thinks
- Every step the agent takes can be found, checked and undone
- With `quickAgreeMaxRisk` off by default, nothing changes on an existing desk
  until Mark turns it on

**Trade-offs:**

- The rule an agent gives is its own words; Capture checks the limits, not the
  rule. Spot-checking stays Mark's
- The weekly count and the waiting count are read from every request each time
  it agrees, which is fine at today's few hundred requests
- Agreeing for the owner skips the owner's own reading of the spec; the
  reviewer's verdict is what stands in for it
- Which requests to clear, score and put on the Friday shortlist is the triage
  agent's job, outside Capture
