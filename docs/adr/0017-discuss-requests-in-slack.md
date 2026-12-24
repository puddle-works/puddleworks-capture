# ADR-0017: Requests can be discussed in Slack, one thread each, acting as the person

## Status

Accepted (2026-11-24). Built in PR #50, released in 2026.11.24.1 with fixes from
its release review. Drafted as an ADR on 2026-11-29 from those records.

Where the Slack app and the Capture app should match ("Slack parity") was
decided later, in [ADR-0024](0024-slack-parity.md).

## Context

**Rationale not recorded.** The records say what was built and how it is kept
safe, but not why Slack was chosen as a place to discuss requests. The owner's
portfolio registry gives Capture's outcome as "Raise, discuss, spec and agree
build requests in Slack and the Capture app, with stand-in agents", which states
the aim without a reason.

Before this, a request could only be discussed with `swamp behavior run`, and
[ADR-003](ADR-003-capture-swamp-extension.md) recorded that this "suits builders
more than outcome owners".

## Decision

- **`@puddleworks/capture/slack`** runs a Slack app over Socket Mode, so it
  needs no public URL. Each request gets one thread in one channel. `/capture`
  raises a request; a reply in the thread is posted on the request.
- **Capture's rules decide every step.** The app runs Capture's own methods, one
  `swamp behavior run` each, with fixed method names and the input as one JSON
  argument read as data, never through a shell.
- **Each person sees only their own buttons**, for the steps Capture's
  `allowedActions` would accept from them now.
- **Who acts comes from Slack's email.** Each Slack user is matched by their
  Slack email to the people list and passed as `as`. Anyone not on the list is
  refused, and nothing in a Slack payload can change who acts.
- **Agreed, Building, Released and a failed router test** are posted into the
  thread.
- Release review fixes (2026.11.24.1): Agree agrees only to the version its
  button showed; Record build takes only JSON for that request or an https URL,
  never a local path; a sync that fails partway doesn't post twice.
- **Tokens live in a swamp vault**, referenced by vault expressions.
- **The channel must be private**, holding only Capture's builders and the
  people who raise requests, because everyone in the channel reads every
  submitted request and its discussion.

## Consequences

**Good:**

- Outcome owners can take part without the command line.
- Slack identity, not a typed `as`, decides who acts.

**Trade-offs:**

- Slack shows the channel to all its members, whatever Capture's sharing rules
  say.
- PR #50 was checked against a stand-in for Slack, not real Slack.

## Question for the owner

Why Slack? The reason for adding a Slack app isn't recorded.
