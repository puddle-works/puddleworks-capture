# ADR-0009: Every spec has a recipe, and the requested phrase is the requirement

## Status

Accepted (2026-10-28). Built in PR #21 (issue #12), released in 2026.10.28.3.
Drafted as an ADR on 2026-11-29 from those records.

Amended by [ADR-0021](0021-spec-kind.md): a spec can be an app instead, with no
recipe. Every request still starts as a recipe
([ADR-0027](0027-one-capture-teams-grow-into.md) CX1) unless the requests
behavior's `newSpecKind` setting says `app` (#131).

## Context

Issue #12: "Every Capture request is for a recipe: a phrasing that should be
answered by one extension method call, with no LLM." What gets built is a new
extension plus a recipe, or only a recipe for an extension that already exists.
Either way, the spec has to say which phrasings it must answer and what the
answers should show.

Specs had no recipe. When a router raised a request, the phrasing it couldn't
answer was the requirement, but it landed only in the description as loose text,
"so it can be lost or reworded in discussion, and nothing checks that the agreed
spec still covers it."

## Decision

- **Every spec has a recipe**: `examples` (each a phrase and what its answer
  shows), `pieces` taken from the phrase, `whenEmpty`, and
  `candidateExtensions`. It says what must be answered, not how it's built.
  There is no request `kind` (dropped on 2026-10-28, issue #12 comment).
- **`propose` refuses** a spec whose recipe has no examples, or an example with
  no answer.
- **A requested phrase is fixed.** `create_request` (and the log-request
  workflow) take an optional `phrase`. It is kept on the request as
  `requestedPhrase`, becomes the recipe's first example, and gets an `R1`
  acceptance criterion naming it. An edit that rewords or moves it is refused,
  and `propose` is refused while no criterion names it. Other phrasings can be
  added.
- **The agreement covers the recipe**: changing it after agreement needs a new
  version.
- **In `outcome-spec/v1`, not v2.** The issue proposed v2. PR #21 put `recipe`
  and `requestedPhrase` into v1 as optional fields, because the Factory's
  outcome-spec contract says an optional field is a v1 change and the Factory
  ignores fields it doesn't know.

## Consequences

**Good:**

- The phrase that started a request can't be lost or reworded on the way to
  agreement.
- A build can be checked against the agreed examples (see
  [ADR-004](ADR-004-build-results.md)).

**Trade-offs:**

- A request still being discussed when this shipped can't be proposed until it
  has a recipe.
- A spec agreed before recipes has none, so it must be revised before it can be
  started ([ADR-005](ADR-005-start-building.md)) or released.
