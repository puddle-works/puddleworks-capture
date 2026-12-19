# ADR-0037: A read may save its derived output

## Status

Proposed (2026-12-19), following the design review approved in Mark's 9b.
Not implemented: [PR #161](https://github.com/puddle-works/puddleworks-capture/pull/161)
also changes Capture's method definitions. This review stops before changing
any file that PR changes.

## Context

[Issue #147](https://github.com/puddle-works/puddleworks-capture/issues/147)
asked whether Capture's reads should declare `kind: "read"`, so a future Swamp
lifecycle would allow them without a transition. Its triage correctly found
that they write resources. The question is whether saving a derived output
disqualifies a read, even when the method changes no request or file.

On Capture main at `64ac44f3`, `get_request`, `list_requests` and
`review_prompt` read people and requests and write `view`, `requestList` and
`reviewPrompt` respectively. The output names are shared: for example,
`view-<id>` does not include the viewer and `requests-<scope>-<status>` does
not include the viewer or maximum count. `export_outcome_spec` also changes the
request's export record and can overwrite a file. `view` is a resource, not a
method. These findings follow the methods in
[`capture.ts`](../../extensions/models/capture.ts), their services in
[`services.ts`](../../extensions/models/_lib/capture/services.ts), and the
store in [`swamp_store.ts`](../../extensions/models/_lib/capture/swamp_store.ts).

### Swamp's contract

The review checked Swamp `20261219.032850.0`, source commit
[`446dc485`](https://github.com/swamp-club/swamp/commit/446dc485afbac973ba58e7df1117c4843b8f97e9),
and first-party extensions at
[`1f96b36`](https://github.com/swamp-club/swamp-extensions/commit/1f96b36ac35092257e152ab15dbd537e7780f89e).

- Swamp [infers kinds only from exact method names](https://github.com/swamp-club/swamp/blob/446dc485afbac973ba58e7df1117c4843b8f97e9/src/domain/models/model.ts#L529-L584).
  `get_request` and `list_requests` do not infer `read` or `list`. An
  unrecognized, unmarked method is treated as mutating. `type describe` reports
  both the resolved kind and whether it was declared or inferred.
- A read or list normally bypasses the
  [lifecycle transition gate](https://github.com/swamp-club/swamp/blob/446dc485afbac973ba58e7df1117c4843b8f97e9/src/domain/models/method_execution_service.ts#L1105-L1168),
  including when a lifecycle is invalid. A stale lifecycle firing anchor can
  still refuse it. Reads skip mutating-method preflight checks and the
  sensitive-output vault preflight; Swamp also has a deleted-resource guard
  specifically for `read` and `update`. These are real behavior changes,
  not just labels.
- `kind` is not a permission boundary or proof of purity. Served method calls
  still require authorization to run the behavior and can be scoped by method;
  data and vault access have their own rules. Swamp trusts the declaration
  rather than verifying that the method writes only its output.
- Swamp explicitly documents that
  [reads can write resources](https://github.com/swamp-club/swamp/blob/446dc485afbac973ba58e7df1117c4843b8f97e9/design/enablers/datastores.md#L12382-L12457).
  Its [method summary](https://github.com/swamp-club/swamp/blob/446dc485afbac973ba58e7df1117c4843b8f97e9/src/domain/reports/builtin/method_summary_report.ts#L48-L74)
  reports returned data handles, including a read's writes. Resource lifetime
  and garbage collection follow the resource specification and overrides,
  not the method kind. A read also writes Swamp's run and report records.
- The first-party [`@swamp/software-factory` `status`](https://github.com/swamp-club/swamp-extensions/blob/1f96b36ac35092257e152ab15dbd537e7780f89e/software-factory/extensions/models/software_factory.ts#L1830-L1871)
  declares `read` and saves a materialized `status` resource. This is an
  example of the intended classification, not proof that every such output is
  safe under concurrency.
- Locking and publication change. A direct read on a filesystem or solo v3
  datastore runs without the behavior lock; team-mode v3 reads hold it for the
  run. A v2 extension datastore pulls and runs unlocked, then tries to publish.
  Publication can be deferred, refused by credentials, or lose a version
  conflict while the method still succeeds. JSON results identify unpublished
  versions. Workflow steps have their own locking. Offline v3 permits read
  methods without a writer lease. Consumers must not mistake this classification
  for a serialized, fresh or globally published result.

### Isolated check

In a new v3 Swamp repository, the published `@swamp/software-factory`
2026.10.23.1 described `status` as declared `read`. Two calls wrote versions 1
and 2 of `status-_factory`; the query showed its `infinite` lifetime and
garbage-collection count of 3, and the method summary listed the output. Before
the second call, a lifecycle was attached locally that allowed only `advance`.
Swamp still allowed `status`, while an unmarked `start` was refused with
`wrong_state`. This did not exercise team mode, v2 publication, permission
denials or concurrent Capture calls; those observations above come from the
linked Swamp source and design.

The published Capture 2026.12.18.4 in the same repository described all four
methods in issue #147 with `kindSource: "none"`.

## Decision

**Yes, a method may declare `kind: "read"` while saving its own derived
output.** For Capture, the method must not change requests, other authoritative
state or files, and its output must be disposable and safe under Swamp's read
locking and publication semantics. A derived resource is still a write; the
kind describes the operation's effect on the underlying domain, not whether
Swamp persists anything.

`get_request`, `list_requests` and `review_prompt` are candidates on their
current code paths. `export_outcome_spec` is not. Before declaring the three,
check their callers and test overlapping runs, especially different viewers
sharing an output name and readers of `data.latest`; a successful run alone
does not guarantee another caller sees its own output. Preserve access checks
and do not rely on preflight checks that a read skips. The change needs the
normal Capture type-version upgrade step and contract tests. Do not attach a
Capture lifecycle merely to classify these methods.

## Consequences

- The three methods can remain available under a future lifecycle without
  presenting the act of saving a view as a request change.
- Existing consumers must tolerate stale, replaced or unpublished derived
  output where Swamp permits it. Shared names make concurrent viewers an
  explicit risk, not something this review has tested or resolved.
- The implementation, upgrade, regression tests, full suite, test-proves-change
  and independent review remain outstanding until the overlap with PR #161 is
  resolved. This ADR does not approve a merge, release or publication.
