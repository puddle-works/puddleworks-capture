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

## Running beside any app already on the Box

The hub is to run as its own app on the `capture` Box, beside any app already
there, and stay the one hub: if such an app already holds Capture records or a
queue, they move into the hub under a reviewed cutover. The owner accepted that
a thread on the Box could still reach the other app's files, provided that app
is backed up and its restore proven first. See
[ADR-0041](../adr/0041-reservoir-is-a-second-box-app.md) and the
[second-app data design](second-app-data-design.md), which describes how the hub
keeps its own data. Nobody has checked yet whether the Box already has an app.

## Moving any first app's records into the hub

A conditional [first-app cutover plan](first-app-cutover-plan.md) says how that
app's records would move into the hub, if an approved inspection finds any.

## Runbooks

Draft runbooks cover [hub deployment](deploy-runbook.md), the
[Amp hub login](amp-login-runbook.md), and the
[Desk cutover](desk-cutover-runbook.md). They identify missing tests and
separate approvals; none is permission to make a live change. As the owner
chose, the hub deploys as its own app on the `capture` Box. If an app is already
there, the hub deploys only after that app is backed up and its restore proven,
and any Capture records or queue it holds move into the hub under their own
reviewed cutover.

After full Box tests, the owner chose to retain the Box test data in a dated
folder and set up fresh active storage before real records enter (Y643 (a)); the
Box run, disposable Box rehearsal, ownership change, archive move, fresh setup,
deploy and any credential each need separate approval.
