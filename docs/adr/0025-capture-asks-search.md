# ADR-0025: Capture asks Search about every new request

## Status

Accepted (2026-12-01). The owner approved S1–S8 (a) of the proposal "Search as
its own component". Supersedes [ADR-0022](0022-search-every-request.md).

## Context

ADR-0022 moved the router's registry search into Capture, so every new request
came with candidate extensions. The owner then asked for search to come out of
Capture into its own component, with the two talking to each other. Harvester
also worked out each extension's adoption barriers, so "what already exists" was
worked out in three places. ADR-001 says the apps share no code, don't read each
other's data, each runs alone, and meet through versioned file contracts.

## Decision

- **Search is its own swamp extension**, `@puddleworks/search`, in its own
  repository. It owns the query, the scope, the filters, the adoption barriers
  and the Reuse / Smoosh / Create hint.
- **`create_request` asks Search for every new request**, as before, with the
  phrase it was asked as or else its title. It runs the Search behavior's `find`
  method as its own swamp run,
  `swamp behavior run <search> find --input
  '{…}' --literal-inputs --json`,
  and reads the `result` data from the output. It asks for 3 candidates with
  their barriers, and passes `capture:<request id>` as `ref` so Search's log can
  be matched to the request. A retry that gives back the same request doesn't
  ask again.
- **It waits at most 20 seconds.** If Search isn't installed, fails, takes too
  long or answers in another format, the request is logged anyway, with a search
  marked `ok: false`, no candidates and no hint. When no Search behavior exists
  at all, the search is also marked `setUp: false` and the page leaves it out
  ([ADR-0027](0027-one-capture-teams-grow-into.md), CX4).
- **What comes back is kept as Search wrote it**, on the request as
  `registrySearch`, in the `puddleworks.dev/search-result/v1` shape. Capture has
  its own copy of that contract, and a test reads Search's example file.
  Searches kept by requests logged before this change have no `format`, `scope`
  or barriers, and still read and show.
- **Candidates go where they went.** The names found join the draft spec's
  `recipe.candidateExtensions` after any the caller gave.
- **Settings.** Capture keeps `searchRegistry` (on or off) and gains `search`,
  the name of the Search behavior, `search` by default. `searchLabel`,
  `searchContentType` and `searchLicensed` move to Search, so every caller gets
  the same scope. The upgrade to 2026.12.01.1 drops them from existing
  instances.
- **The page** shows each candidate's version, whether it is the organisation's,
  and its barriers, under "In the registry".

## Consequences

**Good:**

- Capture, builders, Harvester and later the router get the same candidates and
  barriers, worked out once
- Capture still works without Search, and never names it in its code beyond a
  setting's default
- Barriers stay outside the spec, so the spec hash and the Factory's contract
  are unchanged

**Trade-offs:**

- A new request takes a few seconds longer: about 1 s of swamp start-up, plus
  Search's reads, which it remembers for a day
- A licence filter that was on by default is now Search's, and off by default:
  unlicensed extensions appear, with "no licence" as a barrier
- Capture's CI checks out Search for the contract test, so Search's repository
  must exist and be public
