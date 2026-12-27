# Reservoir and Amp Capture plans

The owner chose two independent Captures and a read-only, eventually consistent
Reservoir on the existing `capture` Box. The Mac Desk keeps Herdr's requests;
Amp's Capture keeps Amp's. Reservoir receives copies, and no request moves
between the two.
[ADR-0042](../adr/0042-reservoir-copies-two-independent-captures.md) records the
decision and the remaining implementation gap.

- [Amp Capture setup](amp-capture-setup-runbook.md) is a draft for review, not
  permission to deploy, inspect the Box, create credentials or move data. It
  carries forward the applicable Y643 empty-start and recovery safeguards.
- [Desk cutover](desk-cutover-runbook.md) is superseded and kept only as the
  historical reviewed draft. Do not use it to move the Mac Desk.
- A separate Reservoir deployment and sender plan still needs review. The
  examples in the main README are local examples, not an approved Box plan.

All live Box actions, credentials, publication and Desk changes require the
owner's separate approval, relayed by the portfolio manager. A review or local
test is not that approval.
