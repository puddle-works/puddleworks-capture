# ADR-0039: Capture's reads stay unmarked

## Status

Accepted (2026-12-24) by the portfolio manager under AUTO-REC, answer Q147-KIND
(a). The owner can still switch to (b) before the next Capture version ships.
Ships with Capture's next version.

## Context

[Issue #147](https://github.com/puddle-works/puddleworks-capture/issues/147)
asked for Capture's read-only methods to declare `kind: "read"`, so that a
lifecycle attached to `@puddleworks/capture/requests` would still let them run.
The issue sets one condition: a method may be marked only if it writes nothing,
because otherwise `kind: "read"` would hide a write.

No method meets that condition. Each one saves something:

- `get_request` saves the request as the caller sees it, as `view-<id>`.
- `list_requests` saves the list as `requests-<scope>-<status>`, with `all` when
  no status is given.
- `review_prompt` saves what a reviewer of the frozen spec is asked, as
  `review-prompt-<id>` (the `reviewPrompt` resource).
- `export_outcome_spec` records the export on the request, saves
  `outcome-spec-<id>` or `outcome-spec-md-<id>`, and with `out` writes a file.
- `view` is a resource, not a method.

No lifecycle is planned. A review on 14 December 2026 decided not to add one to
Capture: swamp keeps one state per behavior, while Capture keeps every request
in one behavior, each with its own state
([thread](https://ampcode.com/threads/T-01a27544-3185-775f-bff9-d236b4b10ef4)).

A design review on 19 December, on the unmerged branch
`puck/147-read-method-adr` (commit `8aa5a93`, its own "ADR-0037", Proposed),
argued that a read may save its own derived output. It is background for this
decision. That review also found that swamp runs a read without the behavior's
lock on a filesystem or solo v3 datastore. It left the shared output names
untested.

## Decision

Capture's methods stay as they are: none declares `kind: "read"`, and no code
changes.

- Marking them would only swap the behavior lock for a label. Today the label
  changes nothing, because no lifecycle is attached and none is planned.
- The saved names are shared. `view-<id>` is not per viewer, and
  `requests-<scope>-<status>` is not per viewer or limit. `review-prompt-<id>`
  is not per reviewer. Two people running these reads without the lock could
  overwrite each other's saved output, so one would read the other's view or
  list.

## Consequences

- Swamp keeps treating these methods as ones that may change data. They keep
  running under the behavior's lock, so each caller's saved output is its own.
- If a lifecycle is ever proposed, revisit this decision together with that
  proposal.
- The owner can still choose option (b): give each saved output a per-viewer
  name (and per-limit for lists), then mark `get_request`, `list_requests` and
  `review_prompt` as reads, with an upgrade step and tests that run overlapping
  readers. That changes the names that recipes and `data.latest` readers use, so
  it needs its own version.
- `puck/147-read-method-adr` stays unmerged as the record of that review.
