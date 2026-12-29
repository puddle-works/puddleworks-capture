# ADR-0029: Specs name no way to build it

## Status

Accepted (2026-12-09), for issue #81. This applies the existing rule that a spec
says what, not how. It adds no field and changes no contract. Narrowed by
[ADR-0043](0043-specs-say-new-or-update.md): `change.extension` names the
published extension an update changes.

## Context

Request #9 was agreed with a desired outcome "built on @swamp/aws/ec2", taken
from its description ("Should build on the existing @swamp/aws/ec2 extension").
It also named the package to build. At build time nothing in that extension
could read an AMI's parent, and the builder had to propose version 2 just to
drop the phrase. The spec review prompt already said a spec names no libraries
"unless the requester truly needs one", but it didn't flag an extension to build
on.

A spec already has a place for these: `recipe.candidateExtensions`, which the
outcome spec exports as "Extensions to start from" for the factory's reuse
check.

## Decision

- An extension, package, library or SDK to build on is named only in
  `recipe.candidateExtensions`, as a hint, not a requirement. No other field
  names one, and no field names what will be built.
- When the requester's words name one, the draft keeps the need behind it and
  moves the name to `candidateExtensions`.
- Something the requester truly must have, such as a platform rule, goes in
  `constraints` with the reason, so the builder sees it is required.
- The builder stand-in's brief says so. The requester stand-in challenges an
  extension named elsewhere without a reason. The spec review prompt shows the
  extensions to start from as a hint and flags one named anywhere else, unless a
  constraint says why. A finding becomes a question, and agreeing already waits
  until questions are resolved.

## Consequences

- No new field, so `outcome-spec/v1`, the spec hash and agreement are unchanged,
  and a factory reads `candidateExtensions` as before.
- Capture checks this through its agents' prompts, not with a rule of its own. A
  spec edited by hand can still name an extension anywhere until the review
  flags it, and a spec that skipped review can be agreed with one.
- Specs agreed before this change are not reopened.
