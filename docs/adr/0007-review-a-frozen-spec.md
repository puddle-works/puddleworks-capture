# ADR-0007: A frozen spec can be reviewed, by a person or an agent, before it is agreed

## Status

Accepted (2026-10-27). Built in PR #11 (issue #8, released in 2026.10.27.5) and
PR #13 (issue #10, released in 2026.10.27.6). Drafted as an ADR on 2026-11-29
from those records.

## Context

Proposing a spec moves the request to Ready for agreement and freezes the spec
so someone can check it before the outcome owner agrees. Issue #8 recorded two
things that got in the way of a real review:

- No role fitted a reviewer. Only the outcome owner and builders could ask for
  changes, and a builder can also edit, decline and export. An observer could do
  nothing, not even post a message.
- `agree` ignored open questions. `propose` refused while questions were open,
  but `agree` didn't, so a question raised during review could be skipped and
  then turn up in the outcome spec's `openQuestions`.

Issue #10 recorded why an agent is worth having as a reviewer: "An agent that
never saw the discussion is a good adversarial reviewer: it reads only the
frozen spec and asks what's missing, vague or untestable before anything is
built." It also recorded the limit: "Capture must keep working without
puddlerouter or any particular agent, so this has to be optional and ship with
Capture."

## Decision

- **A reviewer role** that can post messages and ask for changes, and nothing
  else. The outcome owner or a builder can invite one.
- **Agreeing waits for open questions.** `agree` is refused while any question
  is open, with the same words as `propose`.
- **An optional agent review**, the `@puddleworks/capture-review-spec` workflow.
  It builds a prompt from the frozen spec only (`review_prompt`), has an agent
  behavior the repository supplies answer it, and records the answer
  (`record_review`): each finding becomes a question, and the verdict a
  decision. `major_revision` or `not_safe` also asks for changes.
- **No dependency on any agent.** The repository brings its own agent behavior;
  `@mgreten/cli-agent` is the expected one. The review criteria follow the
  work-item lens of `@atalanta/sdlc-review-lenses` (MIT), credited.
- `review_prompt` is a method, not a `get_request` step, because a CEL
  expression can't render the spec into prompt text, and so the role and status
  are checked before any agent tokens are spent (PR #13).

## Consequences

**Good:**

- A spec can be checked by someone who wasn't in the discussion before anything
  is built.
- A question raised in review can't be skipped at agreement.

**Trade-offs:**

- Reviewing is optional; nothing requires a reviewer on a request.
- The agent's findings are only as good as the agent and provider the repository
  picks.
