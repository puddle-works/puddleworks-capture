# ADR-0014: An agreed spec is revised in one step, with a reason

## Status

Accepted (2026-11-09). Built in PR #35 (issue #4). Drafted as an ADR on
2026-11-29 from those records.

## Context

Issue #4: a builder who learns that an agreed spec needs to change should be
able to upload the revised spec to the original request, with a short reason,
for the outcome owner to agree. It took four method runs (`revise`,
`post_message`, `edit_specification`, `propose`), and the reason was only a
message, not part of the version. The spec a built extension holds is the
exported `outcome-spec/v1` file, "so the natural thing to upload is that file,
edited".

## Decision

- **`revise_specification`**, run by the outcome owner or a builder, revises an
  agreed, building or released request, saves the next version with the reason
  as its `changeSummary`, and proposes it, all in one write.
- **The spec comes as an edited `outcome-spec/v1` file** (whose `request.id`
  must be this request's; only its `specification` is used) or as a
  `specification` body.
- **A stale copy is refused.** `basedOnVersion`, defaulting to the file's
  version, must be the latest. A refused proposal saves nothing.
- **The reason is shown** on the version, beside its agreement and in the
  history, with what changed from the version before. It travels in
  `outcome-spec/v1` as the optional `specification.changeSummary`, and isn't
  part of the spec hash.

## Consequences

**Good:**

- A change after building is one step, and the reason stays with the version.
- A change made to an old copy can't be proposed over a newer version.

**Trade-offs:**

- Revising a released request reopens its spec, even when only the build needs
  correcting. Issue #27 records this as an open point ("a way back to Building
  that doesn't change the spec"); it isn't decided here.
