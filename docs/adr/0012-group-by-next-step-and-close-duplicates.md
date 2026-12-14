# ADR-0012: The list is grouped by your next step, and repeats close as duplicates

## Status

Accepted (2026-11-09). Built in PR #32 (issue #26) and PR #34 (issue #9).
Drafted as an ADR on 2026-11-29 from those records.

## Context

Issue #9: "When you build alone, the page is where you decide what to pick up
next, and it doesn't help much." It grouped requests by status name, newest
first. Tools that log requests, such as puddlerouter, send the same need more
than once, and each repeat became a separate draft, so nothing showed that a
need keeps coming up, "which is the strongest sign that it's worth building."
And a repeat couldn't be closed as one: withdraw is the owner's, and decline is
a builder's and works only from discussing or ready for agreement.

Issue #26: sorting "Being discussed" by last update made the order change
whenever a request was touched, so a request was hard to find again.

## Decision

- **Groups named after the next step**, in this order: Inbox (drafts, oldest
  first), In progress (being discussed, highest number first, from #26), To
  review and Ready to build (oldest first), Building and Released (newest
  first), and Closed (withdrawn, declined, duplicate), folded away.
- **`close_as_duplicate`** (`id`, `of`) moves a draft or open request to a new
  closed status, Duplicate, recording which request it repeats. The outcome
  owner or any builder can. A request can't repeat itself or a closed request.
- **Any builder can close any request as a duplicate**, including a draft they
  couldn't otherwise read, "so a builder can close a bot's repeats" (PR #34).
- **"Asked N times"**: a request shows how many duplicates point at it, linked
  to each.

## Consequences

**Good:**

- The list reads as a to-do list, and a need that keeps being asked for shows as
  such.

**Trade-offs:**

- In progress shows the five highest numbers first, so a lower-numbered request
  stays behind "Show all" even just after it changes (issue #26).
- A builder can close a draft they can't read.
