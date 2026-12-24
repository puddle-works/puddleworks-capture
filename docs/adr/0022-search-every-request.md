# ADR-0022: Capture searches the registry for every new request

## Status

Superseded by [ADR-0025](0025-capture-asks-search.md) (2026-12-01): Search is
its own component, and Capture asks it. Was proposed 2026-11-30.

Decided by the owner (F6a, 30 Nov 2026): Search becomes a feature of Capture and
Factory, not a project of its own. The shape below is this change's; the owner
hasn't reviewed it yet.

## Context

Only requests the router logged came with candidate extensions, because only the
router searched the registry (`searchExtensions` in `puddlerouter.ts`). Requests
from `capture:` turns, Dredge intake or people came with none. So whether
something already did the job was first asked in the Factory, after the request
had been discussed and agreed. ADR-001 says the registry is the only catalogue,
and none of the apps builds its own.

## Decision

- **Every new request is searched for once, when it is created.** The search
  uses the phrase it was asked as, or else its title. A retry that gives back
  the same request doesn't search again.
- **The router's search moves into Capture.** It is the same content-word query
  of at most four words, against `swamp extension search --json`, run without a
  shell. It differs from the router's in three ways. It keeps no day-long cache,
  as requests are logged far less often than turns. It has no allowlist, because
  the candidates are suggestions for a builder, not something run. It doesn't
  search locally installed types, which the filters can't apply to.
- **Deterministic filters only.** The behavior's settings `searchLabel`,
  `searchContentType` and `searchLicensed` become `--label`, `--content-type`
  and `--licensed`. `searchLicensed` is on by default, because an extension
  without a licence can't safely be reused. No model ranks the results.
- **What is found goes where candidates already go.** The first three join the
  draft spec's `recipe.candidateExtensions`, after any the caller gave.
- **A hint, using the Factory's verdicts.** The search is kept on the request as
  `registrySearch`, with a hint that maps onto the Factory `assess` verdicts:
  - **Reuse** (`done`): a candidate is labelled `puddlerouter-recipe`.
  - **Smoosh**: candidates were found. The verdicts are
    `recipe-in-our-extension` and `workflow-in-our-extension` for `@puddleworks`
    ones, and `recipe-in-pack` and `workflow-app` for others.
  - **Create** (`build-functionality`): nothing was found.

  `assess` still decides, after the builder checks each candidate fits.
- **A failed search never stops a request being logged.** It is recorded with
  `ok: false`, no candidates and no hint.

## Consequences

**Good:**

- Every request starts with what already exists, whoever raised it
- Still one catalogue, swamp's registry, and no index to keep

**Trade-offs:**

- Keyword search finds something for almost every request, so the hint says
  Smoosh far more often than it should, and Create is rare. It is a starting
  point for the builder. If labels prove too coarse, a shared `capability-*`
  label vocabulary is the next step, not model ranking
- "Reuse" means an extension ships recipes, not that one answers this phrase
- `create_request` now runs `swamp`, which needs the network. A search that
  can't run is recorded as failed
