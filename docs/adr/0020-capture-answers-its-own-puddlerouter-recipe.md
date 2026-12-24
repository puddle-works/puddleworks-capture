# ADR-0020: Capture ships its own puddlerouter recipe, "last 5 things in capture"

## Status

Accepted (2026-11-27). Built in PR #56, in manifest version 2026.11.27.4.
Drafted as an ADR on 2026-11-29 from those records.

Kept by [ADR-0027](0027-one-capture-teams-grow-into.md) CX3, which answers the
question at the end: the recipes stay in Capture and the sync cost is accepted.
Three more recipes, one per status, followed in 2026.12.06.1. Capture works
without puddlerouter; these recipes are an add-on for a Capture that has it.

## Context

**Rationale not recorded.** PR #56 and commit 2675fcc record what was built and
what it needs, but not why Capture should answer a puddlerouter phrase itself.

## Decision

- **A workflow, `@puddleworks/capture-latest-requests`**, runs `list_requests`
  for the requests the person is on. Its `puddlerouterRecipe` tag makes it a
  recipe: "last 5 things in capture" and its variants (last, latest or recent; 1
  to 99; things, requests or items) answer with one line per request, most
  recently changed first, without calling a model.
- **The extension is labelled `puddlerouter-recipe`**, so
  `@puddleworks/recipes-sync` finds it.
- **It runs as the desk's requester**, from `puddlerouter.yaml`, never from what
  was asked. It needs `@puddleworks/recipes` 2026.11.27.1 or later, which fills
  `as` from it.
- **It isn't labelled `effects-read`**, because Capture also writes (commit
  2675fcc). To answer without asking first, a desk lists the method under
  `reads`.

## Consequences

**Good:**

- Asking what's in Capture costs no model call.

**Trade-offs:**

- Recipes sync pulls every labelled pack its allowlist covers, and
  `@puddleworks/*` is on it by default. So each sync installs Capture in a desk
  that doesn't have it, and updates it to the latest release in one that does.
  The only way to stop that is not to run sync (README).
- Without a `capture` behavior holding the requester on its people list, every
  ask fails, and puddlerouter only says swamp exited 1.

## Question for the owner

Why should Capture carry its own recipe, given the sync cost above?
