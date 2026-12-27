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

## Backup and restore rehearsal

A [backup rehearsal plan](backup-rehearsal-plan.md) describes how to prove, with
made-up data in a scratch folder, that a copy of the whole hub (Capture, the
request cache and the queue) can be restored. It then does the same for a
made-up copy of any app already on the Box, which must be backed up before the
hub is deployed beside it. It has not been run. It is written for one Amp orb
with made-up data only. It signs in with a short-lived Swamp credential made for
it and revoked at the end, as the owner chose. Running it, and creating that
credential, each wait for the owner's approval.
