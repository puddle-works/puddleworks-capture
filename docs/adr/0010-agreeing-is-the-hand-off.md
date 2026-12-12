# ADR-0010: Agreeing is the hand-off; there is no Exported status

## Status

Accepted (2026-10-29). Built in PR #22 (issue #7), released in 2026.10.28.4.
Issue #2 was closed as replaced by it. Drafted as an ADR on 2026-11-29 from
those records.

## Context

Issue #7: agreeing and exporting were two steps that meant the same thing, "this
version is settled and a factory may build it". `export_outcome_spec` didn't
change the spec; it wrote the `outcome-spec/v1` document and moved the request
to Exported. So every request needed one more call after agreement before
anything could be built, and "agreed but not exported means nothing."

Issue #2 had asked for a gate before export. Issue #7 recorded why that is no
longer needed: once agreeing is the go-ahead, a request you aren't ready to
build stays in discussion.

## Decision

- **`agree` writes the outcome spec** (`outcome-spec-<id>`) at the moment of
  agreement, and the request stays Agreed, meaning ready for a factory to build.
- **The Exported status goes.** A request saved as Exported reads as Agreed and
  keeps its export history.
- **`export_outcome_spec` stays** to write the document again or as Markdown. It
  adds to the export history but doesn't change the status.
- The `outcome-spec/v1` contract doesn't change; it has no status field.

## Consequences

**Good:**

- One step from agreement to something a factory can build from.
- Agreed has one meaning: ready to build.

**Trade-offs:**

- There is no separate "not yet" between agreeing and building; a request that
  shouldn't be built yet must not be agreed yet.
