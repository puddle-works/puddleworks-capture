# Capture request list v1

`list_requests` writes `puddleworks.dev/capture-request-list/v1` as the JSON
attributes of its `requestList` output. Its
[JSON Schema](capture-request-list-v1.schema.json) is self-contained, so a
reader can keep its own copy alongside the
[example](capture-request-list-v1.example.json), as ADR-001 requires.

## List requests changed since a time

Use the name of your requests behavior and an account from its people list:

```bash
swamp behavior run team-requests list_requests \
  --input as=olive@example.com --input scope=mine \
  --input changedSince=2026-12-16T09:00:00Z --input max=1000 --json \
  | jq '.dataArtifacts[] | select(.tags.specName == "requestList") | .attributes'
```

Omit `changedSince` for the existing unfiltered read. When provided, it must be
a valid RFC 3339 date-time with `Z` or a numeric timezone offset. The boundary
is exclusive: only `updatedAt > changedSince` matches. Capture compares
instants, so `2026-12-16T10:00:00+01:00` and `2026-12-16T09:00:00Z` mean the
same cutoff. Invalid input fails validation instead of quietly returning an
empty list.

`scope=mine` (the default) lists requests the account participates in.
`scope=available` is for builders and lists open requests they could join.
`status` optionally filters by one of the lower-case statuses in the
[single-request contract](capture-request-v1.md). These rules still apply when
polling. A list is not a feed of every request or of access changes.

## Every shared request, for a Reservoir sender

`scope=shared` lists every request except drafts, whoever is on it, and gives
each item a `people` field: everyone on the request, by email and name, with
their roles. It is what a machine's sender sends to the Reservoir hub
([ADR-0034](../adr/0034-reservoir-one-list-from-many-machines.md),
[ADR-0040](../adr/0040-amp-reaches-the-hub-on-the-capture-box.md)). Only a
builder in the people list may ask for it, because a builder can already read
any request that isn't a draft one at a time; anyone else is refused with
`not_allowed`. Drafts never appear, whoever asks.

`shared` and `people` were added to this version as extras, which v1 allows. A
reader that keeps an older copy of the schema reads `mine` and `available` lists
as before; only a reader that asks for `shared` needs the new copy.

## Guaranteed fields

| Field          | Meaning                                                                                                                                                                                                  |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `format`       | Exactly `puddleworks.dev/capture-request-list/v1`.                                                                                                                                                       |
| `viewer`       | Account identifier Capture read as. Treat it as a string; do not apply a separate email-format check.                                                                                                    |
| `scope`        | `mine`, `available` or `shared`, as requested.                                                                                                                                                           |
| `status`       | Requested status, or `null` when unfiltered.                                                                                                                                                             |
| `changedSince` | Requested cutoff, or `null` when unfiltered.                                                                                                                                                             |
| `items`        | Request summaries, most recently changed first. Every item has `id`, `number`, `title`, `status`, `updatedAt`, `agreedVersion` and `agreedAt`, with the same meanings as in the single-request contract. |
| `truncated`    | More requests matched than `max`. An empty complete list is `items: []` and `truncated: false`.                                                                                                          |
| `fetchedAt`    | Time Capture finished assembling this result. This is not a polling cursor.                                                                                                                              |

The time, scope and status filters apply before `max` (default 500, range
1–1000), including before deciding `truncated`. Equal update times have no
promised order. Existing summary fields, `requests-<scope>-<status or all>`
names and the `requestList` resource spec stay unchanged. Unknown extra fields
are allowed; incompatible core changes need a new format version. Rerun the
method to replace a saved, unversioned list. Retrieve the output from that run,
not an arbitrary latest list another caller may have written.

## Poll without silently skipping results

Keep one checkpoint per behavior, account, scope and status. Capture returns
only requests currently visible in that scope; removal from it has no tombstone.
Periodically refresh the full list to reconcile membership and status changes.

Record a conservative cutoff before starting a successful poll, leave an overlap
for equal timestamp precision and clock skew, and deduplicate by `id` and
`updatedAt`. Never advance a checkpoint from `fetchedAt` or the newest item. If
`truncated` is true, do not advance it: increase `max` and read again. This
version adds no pagination; over 1000 matches requires reconciliation in smaller
disjoint status sets or another agreed recovery process. It cannot promise
lossless polling under arbitrary clock skew or concurrent writes.

Programs replacing a direct data query should configure the behavior name and
acting account, run this method, validate the format and schema, then call
`get_request` or `export_outcome_spec` by item id when needed. Nothing in this
change updates agent-exchange or loop-exchange automatically.
