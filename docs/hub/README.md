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

## One login per Amp thread

The planned shared Amp login cannot prevent one thread from acting on another
thread's queue claim. A [proposed isolation design](thread-isolation-design.md)
describes what must be proved before relying on a separate login per thread; it
is not implemented or approved.
