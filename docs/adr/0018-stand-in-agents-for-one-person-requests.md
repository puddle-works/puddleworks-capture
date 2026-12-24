# ADR-0018: When one person both asks and builds, a stand-in agent plays the other side

## Status

Accepted (2026-11-24). Built in PR #50 (Slack), released in 2026.11.24.1, and
brought to the Capture app in 2026.11.27.2. Drafted as an ADR on 2026-11-29 from
those records.

Where `standInAgent` is enabled was decided later in
[ADR-0024](0024-slack-parity.md), and how the Capture app's one-turn-at-a-time
lock lapses in [ADR-0026](0026-stand-in-turn-timeout.md).

## Context

The README records what stand-ins are for: when one person is both a request's
outcome owner and its builder, a stand-in agent takes the role they aren't
playing, "so the request is still discussed by two sides."

**Rationale not recorded** for why a request needs two sides when one person
holds both roles, and for why decisions are reserved to people. The records
state the rule ("Decisions stay with people, enforced in code", PR #50) but not
the reasoning behind it.

## Decision

- **A stand-in is its own entry** in the people list (`standIn=builder` or
  `standIn=requester`), so the history shows what it said.
- **One rule decides who the person plays**, `personPlays` in
  `extensions/models/_lib/domain/stand_in.ts`: before Agreed they are the
  requester and the builder agent joins; from Agreed on, and for a revision
  waiting for agreement, they are the builder and the requester agent joins.
  When the requester and builder are different people, no agent joins.
- **A stand-in only talks, drafts and proposes.** Capture refuses in code its
  agreeing, asking for changes, resolving questions, posting decisions,
  recording builds or router tests, withdrawing, closing duplicates, owning a
  request and being invited. Every method other than `stand_in_prompt` and
  `record_stand_in_turn` refuses it.
- **A turn runs through an agent behavior** the repository supplies, such as
  `@mgreten/cli-agent`, with the `@puddleworks/capture-stand-in` workflow, as
  the spec review does ([ADR-0007](0007-review-a-frozen-spec.md)).

## Consequences

**Good:**

- Someone building their own request still gets challenged on the spec.
- Every decision is still a person's, whatever the agent says.

**Trade-offs:**

- Each turn costs an agent run, on whatever provider the repository picks.
- The Slack app and the Capture app bring turns in at different moments, and
  pick the stand-in differently (README, Stand-in agents).

## Questions for the owner

Why does a one-person request need a second side, and why are decisions kept
from stand-ins? The rule is recorded; the reasons aren't.
