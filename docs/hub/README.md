# Reservoir hub documents

These documents plan how the Reservoir hub would run on the owner's `capture`
Box. The hub is one shared server holding Capture, its request cache and the
work queue. The documents are drafts and proposals: none is built, deployed or
approved, and none is permission to make a live change. Every live step needs
the owner's own approval, relayed by the portfolio manager.

The decisions behind them are in
[ADR-0034](../adr/0034-reservoir-one-list-from-many-machines.md),
[ADR-0038](../adr/0038-reservoir-hub-cache-and-queue.md) and
[ADR-0040](../adr/0040-amp-reaches-the-hub-on-the-capture-box.md). How to run a
hub and send to it is in the main README.

## Runbooks

Draft runbooks cover [hub deployment](deploy-runbook.md), the
[Amp hub login](amp-login-runbook.md), and the
[Desk cutover](desk-cutover-runbook.md). They identify missing tests and
separate approvals; none is permission to make a live change. As the owner
chose, the hub deploys as its own app on the `capture` Box. If an app is already
there, the hub deploys only after that app is backed up and its restore proven,
and any Capture records or queue it holds move into the hub under their own
reviewed cutover.
