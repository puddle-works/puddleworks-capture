# ADR-0041: A recorded build can gain examples under its own label

## Status

Accepted (2026-12-27). The owner opened issue #166 with the rule below as its
wanted behaviour and acceptance. This ADR amends the label rule recorded in
[ADR-0030](0030-a-standalone-requirements-tracker-first.md) (#138, #145).

## Context

A test counts for a version label: the outcome owner's router test for a recipe,
or acceptance test for an app. So since #138 and #145 a label stands for one
build on a request. `record_build_result` refuses a second result under a label
unless it is the same build, perhaps built later (only `builtAt` may differ).
That stops a test of one build releasing another.

A recipe request releases only when the build result reports each agreed phrase
in `examples`. Four requests in Building (#105, #110, #28 and #144) have a
published version, and a build result recorded without `examples`. The owner's
router test of those versions passed, but each phrase shows as "wasn't
reported", and the label rule refused the same result with the report added.
Publishing a new version only to carry the report would misdescribe what people
installed.

## Decision

`record_build_result` accepts a result under a label it already has when it is
the last result recorded under that label with examples added:

- Every other field, `builtAt` included, is identical.
- Each example already reported is kept exactly, and each new one is a phrase
  not reported before, given once. Changing, removing or repeating an entry is a
  different build and is refused with the #138 message.
- The usual permission applies: the outcome owner or a builder.

Capture adds the new record after the old one and marks it `addsExamples`. The
request's history shows it as "Examples added to the build of" the label, before
any release it caused. Release is then worked out again on the tests already
stored for that label.

## Consequences

- The #138 protection holds: the test of the label tested this same build, as
  the published version, recipe, source and spec hash are unchanged. Only the
  builder's own report of each phrase is new.
- The four blocked requests can release by re-recording their build result with
  `examples`, without a new version or a new test.
- Adding examples to an older build under its label doesn't make it the current
  build: the latest `builtAt` still wins, as before.
- A result that changes `builtAt` and adds examples together is refused. Record
  the examples first, under the stored `builtAt`.
- Once examples are added, recording the original result again changes nothing,
  but no rebuild (a later `builtAt`) is accepted under that label, with or
  without examples: the label now stands for the build with its examples, so a
  rebuild needs a new label.
