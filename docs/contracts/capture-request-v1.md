# Capture request v1

`get_request` writes `puddleworks.dev/capture-request/v1` as the JSON attributes
of its `view` output. Programs read this output, never Capture's stored
`request` resources. This implements
[ADR-0027 CX6](../adr/0027-one-capture-teams-grow-into.md#cx6-a-versioned-read-contract-for-requests)
and [ADR-001](../adr/ADR-001-three-separate-apps.md).

The [JSON Schema](capture-request-v1.schema.json) uses draft 2020-12. The
[example](capture-request-v1.example.json) shows the guaranteed fields; Capture
also returns the existing detail fields.

## Read one request

Replace `team-requests` with the name of your requests behavior, `as` with an
account in its people list, and `id` with a request number, `#number` or id:

```bash
swamp behavior run team-requests get_request \
  --input as=olive@example.com --input id=12 --json \
  | jq '.dataArtifacts[] | select(.tags.specName == "view") | .attributes'
```

Current swamp returns the JSON in `dataArtifacts[].attributes`. If it marks
attributes omitted, use that run's returned data handle to retrieve its output,
not a query over stored requests. The behavior need not be named `capture`.

## Guaranteed fields

| Field           | Meaning                                                                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `format`        | Exactly `puddleworks.dev/capture-request/v1`. Refuse a different version.                                                                        |
| `viewer`        | Account identifier Capture read as, from `as` or `defaultAs`. Treat it as a string; do not apply a separate email-format check.                   |
| `id`            | Opaque request id, suitable for later method calls.                                                                                              |
| `number`        | Positive request number, or `null` for older unnumbered data.                                                                                    |
| `title`         | Request title.                                                                                                                                   |
| `status`        | `draft`, `discussing`, `ready_for_agreement`, `agreed`, `building`, `released`, `withdrawn`, `declined` or `duplicate`.                          |
| `updatedAt`     | RFC 3339 time of the last change to the request, not the time it was read.                                                                       |
| `agreedVersion` | Latest agreed specification version, or `null` before agreement. This is neither the stored resource revision nor the newest draft spec version. |
| `agreedAt`      | RFC 3339 time that version was agreed, or `null` when no agreement is recorded.                                                                  |

An agreement still stands while its replacement is being discussed. Building,
releasing or commenting changes `updatedAt` without changing `agreedAt`. Capture
returns UTC timestamps; readers should compare instants, not strings.

## Compatibility and access

The resource spec `view`, name `view-<id>`, flat detail fields, `agreedVersion`,
`allowedActions` and `specificationEtag` stay as before. Existing callers can
ignore the added fields. The schema permits extra fields so v1 can grow without
breaking readers; programs should depend only on the fields documented here. An
incompatible core change needs a new format version. Previously saved views have
no marker: rerun the method before reading them as v1.

Capture still decides what the acting account may read. An inaccessible request
answers as missing and produces no new view. A CLI `as` is a named account, not
authentication; the repository owner's ability to inspect local storage does not
make it a supported program interface. See [Who acts](../../README.md#who-acts).

For a handoff, call `export_outcome_spec` with this request's id and read the
`outcomeSpec` output (`outcome-spec/v1`), rather than reading an old stored
`outcome-spec-<id>`. The read contract is a summary, not the agreed
specification. See also [the list contract](capture-request-list-v1.md).
