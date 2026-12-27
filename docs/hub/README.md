# Reservoir and Amp Capture plans

The owner chose two independent Captures and an eventually consistent Reservoir
on the existing `capture` Box. The Mac Desk keeps Herdr's requests; Amp's
Capture keeps Amp's. Reservoir receives read-only request copies. Under Y685
(a), builders can claim on Reservoir and the source applies the claim on its
next send. The owner chose to extend agent-exchange's queue, use a 60-minute
lease with a report every 10 minutes, give each builder and source sender its
own login, and reserve stale pickups with a durable record until their outcomes
are known. This claim route is not built.
[ADR-0042](../adr/0042-reservoir-copies-two-independent-captures.md) records the
decision and the remaining implementation gap.

- [Amp Capture setup](amp-capture-setup-runbook.md) is a draft for review, not
  permission to deploy, inspect the Box, create credentials or move data. It
  carries forward the applicable Y643 empty-start and recovery safeguards.
- [Desk cutover](desk-cutover-runbook.md) is superseded and kept only as the
  historical reviewed draft. Do not use it to move the Mac Desk.
- [Claim-list design](claim-list-design.md) records those decisions and proposes
  source pickup and a correction for false move labels; it is not an implemented
  protocol.
- [Two-source check](two-source-check.md) records static findings and tests that
  could not run offline; it does not verify the two-source integration.
- A separate Reservoir deployment and sender plan still needs review. The
  examples in the main README are local examples, not an approved Box plan.

All live Box actions, credentials, publication and Desk changes require the
owner's separate approval, relayed by the portfolio manager. A review or local
test is not that approval.
