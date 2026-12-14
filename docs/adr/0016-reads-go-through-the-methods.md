# ADR-0016: Request data is read through Capture's methods, never a JSON API

## Status

Accepted (2026-11-09). Built in PR #36 (issue #16). Drafted as an ADR on
2026-11-29 from those records.

## Context

Issue #16: everything in Capture should go through the extension's methods and
swamp data, but the viewer also served request data as JSON on 127.0.0.1
(`/api/requests`, `/api/requests/<id>`, `/api/events`). Anything on the machine
could read it, and reading that way bypassed Capture's rules: `get_request`
refuses a draft that isn't shared with the person acting, but the API returned
it. "An agent did exactly that when looking up and checking requests."

## Decision

- **No JSON endpoints for request data.** `serve` renders each page as HTML on
  the server from swamp data, at `/` and `/requests/<id>`.
- **Live reload** uses `/events`, which sends only `changed`; the page then
  reads its own HTML again.
- **Scripts and agents read** with `get_request`, `list_requests` or
  `swamp data query`, where Capture's rules decide what the person acting may
  see.
- The existing protections stay: Host, Origin and Sec-Fetch-Site checks, GET
  only, and the content security policy.

## Consequences

**Good:**

- There is one way to read a request, and Capture's sharing rules apply to it.

**Trade-offs:**

- The page had to move to server rendering, which led to writing it with
  Preact's `h()` in `.ts` files ([ADR-006](ADR-006-preact-on-the-server.md)).
- A script can no longer read the page's data as JSON; it must use the methods.
