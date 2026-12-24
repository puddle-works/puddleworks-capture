# ADR-0033: A tool checks Capture first, and adds a requester instead of a repeat

## Status

Accepted (2026-12-24) on its release record: merged as PR #148 and published in
Capture 2026.12.18.1. Amended by PR #154, published in 2026.12.18.4, so closing
a repeat keeps its requesters and a chain of repeats counts at its end. The
owner asked for it on 18 Dec 2026: "add the ability for harvester to see if
something is already in capture so that we can gather consensus from
requesters".

## Context

Tools log most of Capture's requests. On the owner's desk on 18 Dec 2026, 355 of
the 356 drafts were logged by Intake Bot for Dredge or puddlerouter. A need
asked for again became another draft, and the only way to show that it kept
coming up was for a builder to close each repeat with `close_as_duplicate`
([ADR-0012](0012-group-by-next-step-and-close-duplicates.md)), after the fact.
30 requests were closed that way.

Harvester finds teams that need something. It had no way to ask whether Capture
already has that need, and no way to say "this team wants it too" except by
logging a draft that someone then closes as a repeat. Capture also had no place
to record a second requester: the outcome owner is one person, and the people
list holds only those who take part.

Capture already had a word-matching rule, `possibleDuplicates`, which shows a
stand-in agent the open requests that may repeat the one it is on.

## Decision

- **`find_similar`** takes some text and an optional `sourceRef`, and writes the
  requests that may already ask for it, best first, as `similar-latest` in a
  `puddleworks.dev/capture-similar/v1` shape. It reuses `possibleDuplicates`'s
  rule (two title or phrase words in common, and half of the shorter side's),
  but counts every status, since a withdrawn or declined request answers the
  question too, and counts a duplicate as the request it repeats. A request
  logged with the same `sourceRef`, as its idempotency key, its logged-by
  reference or a requester added from it, scores 1. Each match says how many
  asked for it (`askedBy`), counting the requesters added to the repeats closed
  into it, directly or through a chain of repeats, each source once, so closing
  a repeat loses nobody; the page counts and names them the same way. It changes
  nothing.
- **A builder searches every request**, drafts included, as a builder may
  already close any of them as a duplicate. Anyone else searches what they can
  read. `similar-latest` also records when the search ran, by Capture's clock,
  and who searched (`searchedBy`).
- **`add_requester`** records someone else who asked, on the request, as a name,
  an optional email, the `sourceRef` where the ask was found and a note in their
  words. They need not be in the people list and get no role: a requester is
  evidence of demand, not a participant. The outcome owner or any builder can
  add one, on any request but a duplicate (add to the one it repeats). The same
  `sourceRef` or email again changes nothing, so a tool can retry, even after
  the request was closed as a duplicate; the run says it changed nothing. A
  request keeps at most 200 requesters.
- **`remove_requester`** takes one away by its `sourceRef`, such as a wrong
  match, so it stops counting. The same people can, on any request. One not
  there changes nothing. `get_request`'s view lists a request's requesters
  (#151).
- **The page counts them.** "Asked N times" counts the request, its repeats and
  its requesters, and names the requesters. A person counts once, matched by
  `sourceRef` or email as `add_requester` matches them, even when they were
  added to two requests and one was later closed into the other.
- **No model decides a match.** Words only, as with Search
  ([ADR-0022](0022-search-every-request.md)). The caller decides what to do with
  a match, and its threshold.

## Consequences

**Good:**

- A need asked for by several teams shows as one request with its support
  counted, which the backlog triage can rank by
- Callers stop making repeats, rather than a builder closing them afterwards
- Nothing about statuses, permissions for agreeing, spec hashes or contracts
  changes

**Trade-offs:**

- Word matching misses a need asked in quite different words, and can match two
  different needs that share words. Callers should add to a match only above a
  high score, and log a new draft otherwise; a builder can still close a missed
  repeat
- A builder sees the number, title, status and score of every draft through
  `find_similar`, and can add requesters to it, though the draft's own page and
  `get_request` stay closed to a builder who isn't on it. This is deliberate, as
  a builder may already close any draft as a duplicate. The requesters
  themselves show only to those who can read the request: its participants, and
  builders once it is submitted
- Requesters are on the request, so they travel in `capture-snapshot/v1`; an
  older Capture reading a snapshot ignores them
- find_similar, the page and the weekly triage each look up a request's repeats
  and requesters by walking every request, and follow each chain of repeats, so
  one run costs about O(n²·d) for n requests and chains d long (#160). That is
  fine at a few hundred requests; building the lookup once per run is the fix
  when desks grow
