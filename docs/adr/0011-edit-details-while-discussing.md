# ADR-0011: A request's details can be edited while it is being discussed

## Status

Accepted (2026-11-04). Built in PR #25 (issue #24). Drafted as an ADR on
2026-11-29 from those records.

## Context

Issue #24: `edit_details` worked only on a draft. Discussion often shows that a
request's title is wrong, or that it should become a different piece of work,
and the only fix was to withdraw it and log a new one, losing its number,
messages, people and draft spec. This mattered most for requests an intake bot
logs, which are submitted at once and owned by the bot.

The issue also recorded why details must stay fixed once agreed: "An agreed
outcome spec carries the request's title, so the title should stay fixed once
there is an agreement."

## Decision

- **The outcome owner can edit** the title, description and current process
  while the request is a draft or being discussed: the same states as
  `edit_specification` (PR #25).
- **Ready for agreement** must be sent back with `request_changes` first, as for
  the spec. This answers the issue's open question 1.
- **Agreed and later, and closed requests, still refuse.**
- Every change after submission shows in the history.

## Consequences

**Good:**

- A request can be renamed or reshaped in discussion without losing its record.

**Trade-offs:**

- Only the outcome owner can edit. The issue's open question 2, who may edit a
  bot-owned request, wasn't decided here (PR #25). Handing the request to the
  person who asked
  ([ADR-0015](0015-the-person-who-asked-owns-a-logged-request.md)) is the way
  recorded since.
