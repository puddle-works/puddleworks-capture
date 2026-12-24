# ADR-0031: Two trusts kept: a build result's address, and where exports go

## Status

Accepted (2026-12-14), for issue #120. The adversarial review of 2026.12.10.1
found two places where Capture trusts its caller more than it has to, and asked
for each to be kept and recorded, or tightened. This ADR keeps both. The owner
accepted it by approving its merge (#143, his answer CFX (a) on 14 Dec 2026). If
he would rather tighten either later, the change is small and is described under
each decision.

## Context

**A build result names its request by any address.** `record_build_result` finds
the request a build result is for from `source.url`, the request page's address
in the outcome spec. It takes the id from the last `/requests/<id>` of the path
and ignores the host (`requestIdOf` in
`extensions/models/_lib/domain/build_result.ts`). So a result whose `source.url`
names another site's page is matched to this Capture's request with that id.

The page's address can change after a spec is agreed: Capture may move to
another host or port, or be reached by another name, such as `localhost` and the
Mac's name. Checking the host would refuse results built from specs exported
before such a move. The result's `source.version` and `source.specHash` already
pin what was built: a result is refused unless they are the agreed version and
the hash of the spec agreed for it.

**An export can be written to any full path.** `export_outcome_spec` takes
`out`, a file to write the document to. A relative path is refused if it climbs
out of the repository with `..`, but a full path is written wherever the process
running swamp can write.

Only the request's participants can export it. The factory hand-off in the
README writes the outcome spec to a full path in the factory's own checkout,
which isn't in Capture's repository, and `export_snapshot` has taken a full path
since 2026.11.27. A swamp method already runs as the person who ran swamp, with
their file access.

## Decision

- **A build result's `source.url` is matched by its `/requests/<id>` alone,**
  whatever its host. What was built is checked by `source.version` and
  `source.specHash`, not by the address. To tighten it later, compare the host
  with the address Capture writes into new outcome specs, and accept other hosts
  only for specs agreed before a move.
- **`export_outcome_spec`'s `out` may be any full path the process can write,**
  as `export_snapshot`'s path may. A relative path stays inside the repository.
  To tighten it later, refuse a full path outside the repository and have the
  factory read the spec from Capture's repository, or from the method's output
  instead.

## Consequences

- A factory, or anyone, can record a build result against a request by its id
  from any address. It is still refused unless its version and spec hash are the
  ones agreed, and only builders and the request's outcome owner can record one.
- A participant can write an export anywhere they could write a file themselves,
  including over a file already there. Nothing is written for a request they
  can't read.
- Moving Capture to another address doesn't break build results from specs
  exported before the move, and the README's factory hand-off works as written.
