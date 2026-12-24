# ADR-0023: Define in proportion to risk and size

## Status

Accepted (2026-12-11). Proposed 2026-11-30, after the owner decided (F6a, 30 Nov
2026) that Define becomes a feature of Capture, not a project of its own. The
shape below shipped in 2026.12.01.1.

## Context

Every request needed the same spec before it could be proposed: a problem
statement, a desired outcome, scope and acceptance criteria. That is too much
for a small, harmless change, and too little for one that touches sensitive data
or runs somewhere that matters. It says nothing about security, who else must
approve, where it runs or what is expected of it once running. The Factory is
also about to refuse a spec whose hash doesn't match the one Capture agreed, so
whatever is added must be inside the hash.

## Decision

- **Two separate fields, said together.** `risk` is `low`, `medium` or `high`,
  and `complexity` is `small` or `large`. A spec that says one must say the
  other. A spec that says neither is held to the full spec, as before, so
  nothing already written changes.
- **Low and small is the light Define.** It needs only acceptance criteria and
  effects (whether it reads or writes), which the outcome owner agrees. The
  problem statement, desired outcome and scope may be left empty.
- **Effects are needed once risk and size are said**, at any risk. A spec
  without them already counts as changing things; now it can't be proposed.
- **Medium or high risk needs four more**, at either size:
  - `security`, a list of what it must keep safe, and how;
  - `approvers`, a list of who else must approve it besides the outcome owner;
  - `environment`, text saying where it runs;
  - `operationalExpectations`, a list of what is expected of it once running.

  Each must say something; blank entries don't count. Approvers are recorded,
  not asked: Capture doesn't wait for them.
- **Low and large needs the full spec and effects**, but not the four. Size
  alone doesn't make something risky.
- **A recipe spec still needs its recipe**, whatever its size, as it is what the
  request is released on.
- **The spec hash covers all six.** The hash is the SHA-256 of the whole
  specification content as canonical JSON, so new content fields are inside it.
  A test checks that changing any of them changes the hash, and that a build
  result whose hash leaves one out is refused. A spec that says none of them has
  none of their keys, so it hashes as before.
- **An edit that leaves them out keeps them**, as with the recipe and effects.
  So Slack's spec form, which doesn't show them, doesn't drop them.
- **The contract stays outcome-spec/v1**, with six optional fields, as its rule
  and ADR-001's allow.

## Consequences

**Good:**

- Small, low-risk requests get to agreement faster
- Risky ones can't be agreed without saying how they are kept safe, who
  approves, where they run and how they are looked after
- The Factory can check the whole agreed spec, these fields included, against
  the hash

**Trade-offs:**

- Risk and size are what the people writing the spec say. Nothing checks them
  against what the spec describes; the outcome owner agreeing is the check
- Slack's form and the stand-in agent don't ask for them. They are written with
  `edit_specification` or `revise_specification`
- A reader that doesn't know the fields still reads the spec. The Factory's copy
  of the contract has to learn them to recompute the hash
