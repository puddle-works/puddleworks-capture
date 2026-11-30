# ADR-0021: A spec can describe an app as well as a recipe

## Status

Proposed (2026-11-30).

Decided by Mark (F6a, 30 Nov 2026): Search and Define become features of Capture
and Factory, and a Capture spec can describe an app as well as a chat recipe.
The shape below is this change's; Mark hasn't reviewed it yet.

Amends [ADR-004](ADR-004-build-results.md) and
[ADR-005](ADR-005-start-building.md), and ADR-0009 (every spec has a recipe, on
the unmerged `puck/docs` branch), which assumed every request is answered by a
recipe.

## Context

Every outcome spec had to carry a recipe: the phrases puddlerouter answers
without calling a model. Released meant the published recipe had every agreed
phrase and the outcome owner had sent each one through puddlerouter. That suits
"list my stale repos", but not an app that isn't asked anything through a chat,
such as swamp-crm, the AMI patcher, DORA change evidence or Zettel. Those
couldn't go through Capture at all.

## Decision

- **The spec says its kind.** `specification.kind` is `recipe` or `app`. It is
  optional, and none means `recipe`, as every spec was before.
- **A recipe is needed only for a recipe spec.** An app spec is proposed without
  one, and isn't held to a requested phrase, which only a recipe answers. Every
  other proposal rule stands.
- **An app is released on the outcome owner's acceptance test.** A new method,
  `record_acceptance_test`, records the outcome owner trying the published
  version: `passed` or `failed`, with an optional note, for each agreed
  acceptance criterion. Released needs a published build and the owner's latest
  test of that version passing every criterion. It plays the part the router
  test plays for a recipe: only the outcome owner records one, each replaces the
  last for that version, the same test twice changes nothing, and a failing
  retest takes a Released request back to Building. The builder's `examples` and
  the published `recipe` aren't needed. A router test of an app, or an
  acceptance test of a recipe, is refused.
- **Start building needs something to release on**: recipe examples for a recipe
  spec, acceptance criteria for an app spec.
- **The contract stays outcome-spec/v1.** Its rule, and ADR-001's, is that
  writers may add optional fields and readers ignore fields they don't know, and
  `recipe` was already optional. So `kind` is added as an optional field, not a
  new format version. A spec without it reads, hashes and exports exactly as
  before, so every agreement and spec hash already made still holds.
- **`kind` is part of what is agreed.** The spec hash covers the whole
  specification content, so it covers `kind`; changing it after agreement takes
  a new version.

## Consequences

**Good:**

- Apps that aren't chat recipes can go through Capture's lifecycle, with the
  same accountability: the person who asked says whether it does what they
  agreed
- Nothing already saved or agreed changes

**Trade-offs:**

- A reader that doesn't know `kind` sees an app spec as a recipe spec with no
  recipe. The Factory's copy of the contract has to learn it (handled
  separately)
- The acceptance test is the outcome owner's word, as the router test is.
  Capture doesn't run anything
- The page and Slack show an app's acceptance test only through what still stops
  it being released; they have no form for recording one yet
