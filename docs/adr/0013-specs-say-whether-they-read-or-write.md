# ADR-0013: A spec says whether its outcome only reads or changes things

## Status

Accepted (2026-11-09). Built in PR #33 (issue #5). Drafted as an ADR on
2026-11-29 from those records.

## Context

Issue #5: the outcome spec didn't say whether the agreed outcome only reads or
also changes things. That matters to whatever acts on it: "a router may run a
read-only result straight away, but must ask the user before running one that
changes things. That decision should come from what the two parties agreed, not
from a guess."

## Decision

- **An optional `effects` field** on the specification:
  `{ kind: read | write, changes: [...] }`. `changes` names each change in plain
  words, is needed for `write` and must be empty for `read`.
- **No `effects` counts as `write`**, "so a missing field is never taken as
  safe."
- **It is part of what is agreed**: the agreement's hash covers it, so changing
  it after agreement needs a new version. An edit that leaves it out keeps the
  one there.
- **In `outcome-spec/v1`** as the optional `specification.effects`, because the
  v1 contract allows optional fields and the Factory ignores ones it doesn't
  know (PR #33).
- **Proposing doesn't require it** (PR #33).

## Consequences

**Good:**

- Whatever acts on an agreed spec can tell whether to ask first, from what was
  agreed.

**Trade-offs:**

- Because proposing doesn't require it, a spec can be agreed without saying, and
  then counts as `write`.
- Carrying it through the Factory to the router was left as follow-up work there
  (PR #33).

## Question for the owner

Issue #12 said every spec needs `effects`, but PR #33 made proposing not require
it. The reason for that choice isn't recorded.
