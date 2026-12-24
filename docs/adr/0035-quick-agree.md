# ADR-0035: Quick Agree: an agent takes the owner's steps within limits

## Status

Proposed (2026-12-18). Merged as PR #149 and published in Capture 2026.12.18.3,
with the weekly triage (ADR-0036), and with Quick Agree switched off
(`quickAgreeMaxRisk` off) until the desk's owner says to turn it on. The desk's
owner approved merging and releasing it on 18 December 2026 ("1a"). The desk's
owner decided it on 18 December 2026 in his answers to the Capture backlog
triage plan: "T1a T2c but with a limit of 100 a week T3b T4a T5c T6a T7a T8a",
and then "Pause at 50".

## Context

The owner's desk held 364 drafts on 18 December 2026, nearly all raised by
tools, and about 140 more arrive each week. He can't read them all. Only the
outcome owner can submit, agree or withdraw a request, and a stand-in agent may
only talk, draft and propose
([ADR-0018](0018-stand-in-agents-for-one-person-requests.md)). So an agent could
help only by signing in as the owner, and its steps would look like his. A
withdrawn request couldn't be reopened.

The owner chose (T4 a) to let an agent agree on his behalf within limits he
sets, and to let Quick Agree's withdrawals be reopened, with both on the
request's history. He set the limits as low or medium risk, at most 100 agreed a
week (T2), pausing while 50 or more agreed requests wait to be built.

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
  version up for agreement. High risk is never agreed this way. Only a verdict
  by a reviewer other than the agent, posted once the version was proposed,
  counts (#155): the agent can't pass its own work, even when invited as a
  reviewer, and a verdict typed in before the version existed doesn't count.
- **`reopen`** undoes a withdrawal Quick Agree made, or a duplicate closing the
  weekly triage made ([ADR-0036](0036-weekly-triage.md)), back to the step the
  request was at. The owner or that agent can, even when the agent isn't on the
  request, but the agent only while it still acts for the owner: taking its
  `actsFor` away takes its undo away too, and a stand-in never can. A request a
  person closed stays closed.
- **An agent learns nothing about requests it doesn't act for.** `act_for` on a
  request of someone else answers "no such request", the same as a request that
  doesn't exist, unless the agent can read it anyway.
- **`actsFor` travels in a snapshot**, so an exported desk keeps its agents.
- **The page** shows each such step as "<agent> for <owner>", with its note,
  naming the owner it acted for even after the request changed hands.

## Consequences

**Good:**

- The desk's owner sets the limits in one place, and Capture refuses anything
  past them, whatever the agent thinks
- Every step the agent takes can be found, checked and undone
- With `quickAgreeMaxRisk` off by default, nothing changes on an existing desk
  until the desk's owner turns it on

**Trade-offs:**

- The rule an agent gives is its own words; Capture checks the limits, not the
  rule. Spot-checking stays the owner's
- The weekly count and the waiting count are read from every request each time
  it agrees, which is fine at today's few hundred requests
- Agreeing for the owner skips the owner's own reading of the spec; the
  reviewer's verdict is what stands in for it
- A verdict is still read from the words of a decision message, so a reviewer
  who types "Review of version 2: ready." with `post_message` passes the version
  as surely as with `record_review`. A reviewer is trusted with their verdict
  either way; a field only `record_review` writes would make it stricter, at the
  cost of a change to the stored messages
- Which requests to clear, score and put on the Friday shortlist is the triage
  agent's job, outside Capture
