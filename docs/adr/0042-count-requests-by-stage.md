# ADR-0042: Count requests by stage with a method of its own

## Status

Accepted (2026-12-29). Request #925, agreed at version 1, asks for exact counts
of the requests in one stage, or in each, answered by puddlerouter without a
model. Ships with Capture 2026.12.29.1.

## Context

Asking puddlerouter how many requests are in a stage went to a model. Capture's
recipes ([ADR-0020](0020-capture-answers-its-own-puddlerouter-recipe.md), and
the status recipes of request #179) list the latest requests, or the latest in
Draft, Discussing or Agreed, up to 20, and give no total. Counting what
`list_requests` returns is not exact either: it stops at `max` (500 by default,
1000 at most), and a stage can hold more than 500 requests. The request puts any
change to `list_requests` or to the existing recipes out of scope.

The recipe engine (`@puddleworks/recipes`) passes a captured piece to the method
unchanged, and takes only an `int`, a `repo` or a `word`. So a captured stage
would reach Capture as typed ("Draft"), and "ready for agreement", with its
spaces, can't be captured at all. The engine shows a recipe's `empty` text only
when the list its `each` names is empty.

## Decision

- A new method, `count_requests` (`as`, and an optional `stage`), counts the
  requests the person acting is on, by the same test as
  `list_requests scope=mine`. It reads every request, with no limit, and saves
  no request. It writes one count, `request-count-<stage>` or
  `request-count-all` (`puddleworks.dev/capture-request-count/v1`): `total`,
  every stage asked for with its number in lifecycle order (`stages`, zeros
  kept), and those with at least one (`nonEmpty`).
- Ten recipes: one per stage, with the stage fixed in its step and nothing
  captured, and one for every stage. A stage's recipe lists `nonEmpty`, so a
  stage with none gives the agreed "No requests are in that stage."; the
  every-stage recipe lists `stages`, so a stage with none shows 0.
- The stage names are the request's words (Discussing, not the page's "Being
  discussed").
- `count_requests` is not marked `kind: "read"`, for the reason
  [ADR-0039](0039-captures-reads-stay-unmarked.md) gives: it saves its own
  output under a name shared by every viewer, so it keeps the behavior's lock.

## Consequences

- A count is always exact, however many requests a stage holds, and costs one
  read of every request, as `list_requests` does.
- Ten workflows where one would do if the engine could pass a phrase like "ready
  for agreement" as a stage. A later engine that can map a captured phrase to a
  value could fold the nine into one, under a new version.
- To answer without asking first, a desk lists
  `@puddleworks/capture/requests count_requests` under `reads` in its
  `puddlerouter.yaml`, beside `list_requests`.
- Like `list_requests`, the stored count is the last one asked for by anyone: a
  reader of `request-count-<stage>` gets whoever ran it last.
