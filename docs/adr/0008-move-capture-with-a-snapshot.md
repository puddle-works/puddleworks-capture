# ADR-0008: Capture's record moves between repositories as one snapshot file

## Status

Accepted (2026-10-28). Built in PR #19 (issue #18), released in 2026.10.28.2.
Drafted as an ADR on 2026-11-29 from those records.

## Context

Issue #18: Capture's people and requests live in one swamp repository's data,
and there was no way to move them. swamp has no per-behavior data export, and
`swamp datastore setup` moves a repository's whole datastore, not just Capture's
part. `import` already read a `capture-snapshot/v1` file, but only the retired
Node app could write one, and import renumbered every request, so a request
known as #24 could come out as another number.

The move was needed to put the live record in the desk (see the 2026-11-09 note
in [ADR-003](ADR-003-capture-swamp-extension.md)).

## Decision

- **`export_snapshot`** writes everything Capture holds, the people list and
  every request as stored with its number, to a `capture-snapshot/v1` file. It
  refuses to overwrite a file, and records what it wrote as `exportResult`.
- It is a whole-record copy for moving Capture, not a read as one person, so
  sharing rules don't limit it.
- **`import` keeps numbers** when the snapshot gives one that isn't taken here;
  otherwise the request gets the next free number. Snapshots without numbers
  (the Node app's) import as before. Importing the same file again adds nothing.

## Consequences

**Good:**

- Capture can be moved to another repository with its numbers, history and
  idempotency keys intact, so a program logging with the same `sourceRef` gets
  the same request back.

**Trade-offs:**

- The file holds everyone's email and every request, whatever its sharing. The
  README says to keep it out of git and delete it once the move is checked.
- A number already taken in the new repository changes.
