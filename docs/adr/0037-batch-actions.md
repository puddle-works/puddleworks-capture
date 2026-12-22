# ADR-0037: Many actions from one file, in one locked run

## Status

Accepted (2026-12-22). The outcome owner agreed version 2 of request #103 and
its build plan on 22 December 2026. Ships in Capture 2026.12.22.1.

## Context

Working through a list of requests meant one method run per action, often from a
script. Each run waited for Capture's lock on its own, another person's change
could land between two of them, and nothing kept what came of the whole list.
swamp holds a behavior's lock for a method's whole run, so one method that takes
the whole list needs no lock of its own.

## Decision

- **`run_batch`** reads a JSON file of up to 500 actions and runs them in order
  in one method run. Each goes through the same use case as the method it is
  named after, so permissions, states and refusals are the single method's. It
  takes nine: `edit_specification`, `revise_specification`, `propose`, `submit`,
  `withdraw`, `join_request`, `edit_details`, `close_as_duplicate` and
  `request_changes`. It never agrees, builds, declines or deletes.
- **`as` is always given.** A batch never falls back to `defaultAs`.
- **The file is checked whole, first**, with every spec file it names. Any
  problem refuses the lot and lists them all. Spec files are read from disk, not
  a URL, since a fetch would hold the lock.
- **An `etag` names the request as it was read.** `get_request` and
  `list_requests` give it, and every saved change raises it. It is compared with
  the request as the run found it, so one etag serves several actions on the
  request. A mismatch skips the action. `specificationEtag` is unchanged.
- **A run is not all or nothing.** An action that doesn't fit the request's
  state is skipped, one refused for another reason failed. After a failure, a
  mismatched etag or a spec that wasn't applied, the later actions on that
  request are skipped, so an old spec is never proposed in place of the new one.
  Other requests go on.
- **`batch-latest` keeps the last run**, saved before the first action, about
  once a second and at the end: each action's outcome, and each request's state
  before, expected (where its last state-changing action leads, whether or not
  it ran) and read back after. The early saves are for reading while it runs;
  one after each action took about 65 MB for 500 actions. swamp drops all a
  killed run wrote, so its actions and its record both go, and the last run
  before it stays the answer. It is separate from `triage-latest`, the weekly
  triage's.
- **A request the person can't read is recorded only as the file names it**,
  with the words for a request that isn't there. That is checked before the
  etag, so guessing one tells nothing. A builder may still close a draft they
  can't read as a duplicate, as `close_as_duplicate` allows.
- **`batch_latest`** answers from that record. It is a `read` method, so it
  answers while a batch runs, and two recipe workflows call it.

## Consequences

**Good:**

- Nothing changes Capture between two actions of a run
- Running a file again skips the steps already taken
- "Show the last capture triage run" is answered without a model

**Trade-offs:**

- Everything else that changes Capture waits until the run ends, and gives up if
  its own lock wait is shorter
- Actions already done stay done when a later one fails
- Without an `etag`, running a file again writes its spec over one written since
- Only the last run is kept as the answer; earlier ones stay in swamp's data
  until its garbage collection
