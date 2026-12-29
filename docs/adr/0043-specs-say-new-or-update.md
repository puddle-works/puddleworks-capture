# ADR-0043: A spec says whether it builds a new extension or updates one

## Status

Accepted (2026-12-29). The owner chose BUILD-TARGET (a): Capture records whether
a build creates a new extension or updates an existing one.

## Context

The Factory should send an update to the factory of the extension it updates,
and start a new one only for a new extension. Nothing in a spec said which. An
update was marked only by habit: a title prefix, a description such as "Upgrade
request for the published @puddleworks/X", and the extension listed in
`recipe.candidateExtensions`. That list also holds extensions that are only
reused, and the Factory's copy of the contract drops it on read, so neither
could tell a factory what to update.

## Decision

- The spec gains an optional `change`: `{"kind": "new"}`, or
  `{"kind": "update", "extension": "@puddleworks/<name>"}`. An update must name
  an extension in the puddleworks collective; a new one must name none.
- A spec without `change` hasn't said. It is unknown, never read as new, so
  older specs keep their meaning.
- `create_request` takes `change` and starts the draft spec with it.
  `edit_specification` and `revise_specification` take it as part of the spec,
  and an edit that leaves it out keeps the one there, as with `effects`.
- It is spec content, so the spec hash covers it. A spec without it hashes as
  before, so existing agreements and exports still match.
- This narrows [ADR-0029](0029-specs-name-no-way-to-build.md), under which no
  field named what will be built. `change.extension` may name the published
  extension an update changes, and the stand-in agents' brief says it is not an
  extension named out of place. Everything else ADR-0029 says stands.
- `outcome-spec/v1` carries it as the optional `specification.change`, added as
  that contract allows: readers ignore fields they don't know. The Markdown
  export has a "New or an update" section and the request page shows it, both
  only when it is set.

## Consequences

- A factory can route an update from the agreed spec alone, once it reads
  `specification.change`. The Factory's copy of the contract drops the field
  today, though its hash check reads the spec as written and still passes.
- Open requests say nothing until someone sets it. Filling it in on them is
  separate work, done through `edit_specification` or `revise_specification`.
- Once set, it can be changed but not taken back to unknown, as with `effects`
  and `kind`: an edit that leaves it out keeps it.
- An update names one extension, as `@puddleworks/<name>` with no further
  segment, as the Factory names the extension it builds. A behavior type such as
  `@puddleworks/capture/requests` is refused.
- Setting or changing it on an agreed spec takes a new version and a new
  agreement, as any change to agreed content does.
