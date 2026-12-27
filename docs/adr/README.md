# Decision records

Each record says what was decided about Capture, why, and what it costs. Each
has a Status, Context, Decision and Consequences. Where the reason for a
decision was never written down, its Context says "rationale not recorded" and
it ends with a question for the owner.

The first six use the older name form, `ADR-00N-title.md`. They are kept as they
are, because the README and `tests/independence_test.ts` link to them. From 0007
on, records are named `NNNN-title.md`.

ADR-0007 to ADR-0020 were drafted on 2026-11-29 from decisions already recorded
in this repository's issues, pull requests and commits, its Beads, and the
owner's portfolio registry. Their dates are when each change was merged.

| ADR                                                              | Decision                                                                    | Status                                                                  |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| [ADR-001](ADR-001-three-separate-apps.md)                        | Puddleworks is three separate swamp applications                            | Accepted                                                                |
| [ADR-002](ADR-002-capture-standalone.md)                         | Capture is a standalone product                                             | Superseded by ADR-003                                                   |
| [ADR-003](ADR-003-capture-swamp-extension.md)                    | Capture is a swamp extension with a read-only page                          | Accepted                                                                |
| [ADR-004](ADR-004-build-results.md)                              | Capture records build results: Building, then Released                      | Accepted, amended                                                       |
| [ADR-005](ADR-005-start-building.md)                             | A builder can start building before there is a build result                 | Accepted                                                                |
| [ADR-006](ADR-006-preact-on-the-server.md)                       | A web UI is Preact rendered on the server                                   | Accepted                                                                |
| [ADR-0007](0007-review-a-frozen-spec.md)                         | A frozen spec can be reviewed, by a person or an agent, before it is agreed | Accepted (2026-10-27)                                                   |
| [ADR-0008](0008-move-capture-with-a-snapshot.md)                 | Capture's record moves between repositories as one snapshot file            | Accepted (2026-10-28)                                                   |
| [ADR-0009](0009-every-spec-has-a-recipe.md)                      | Every spec has a recipe, and the requested phrase is the requirement        | Accepted, amended                                                       |
| [ADR-0010](0010-agreeing-is-the-hand-off.md)                     | Agreeing is the hand-off; there is no Exported status                       | Accepted (2026-10-29)                                                   |
| [ADR-0011](0011-edit-details-while-discussing.md)                | A request's details can be edited while it is being discussed               | Accepted (2026-11-04)                                                   |
| [ADR-0012](0012-group-by-next-step-and-close-duplicates.md)      | The list is grouped by your next step, and repeats close as duplicates      | Accepted (2026-11-09)                                                   |
| [ADR-0013](0013-specs-say-whether-they-read-or-write.md)         | A spec says whether its outcome only reads or changes things                | Accepted (2026-11-09)                                                   |
| [ADR-0014](0014-revise-an-agreed-spec-with-a-reason.md)          | An agreed spec is revised in one step, with a reason                        | Accepted (2026-11-09)                                                   |
| [ADR-0015](0015-the-person-who-asked-owns-a-logged-request.md)   | A logged request is owned by the person who asked, not the logging bot      | Accepted (2026-11-09)                                                   |
| [ADR-0016](0016-reads-go-through-the-methods.md)                 | Request data is read through Capture's methods, never a JSON API            | Accepted (2026-11-09)                                                   |
| [ADR-0017](0017-discuss-requests-in-slack.md)                    | Requests can be discussed in Slack, one thread each, acting as the person   | Accepted (2026-11-24)                                                   |
| [ADR-0018](0018-stand-in-agents-for-one-person-requests.md)      | When one person both asks and builds, a stand-in agent plays the other side | Accepted (2026-11-24)                                                   |
| [ADR-0019](0019-the-capture-app-acts-as-the-signed-in-person.md) | The Capture app sends nothing out, and acts as whoever is signed in         | Accepted (2026-11-27)                                                   |
| [ADR-0020](0020-capture-answers-its-own-puddlerouter-recipe.md)  | Capture ships its own puddlerouter recipe, "last 5 things in capture"       | Accepted (2026-11-27)                                                   |
| [ADR-0021](0021-spec-kind.md)                                    | A spec can describe an app as well as a recipe                              | Accepted (2026-12-11)                                                   |
| [ADR-0022](0022-search-every-request.md)                         | Capture searches the registry for every new request                         | Superseded by 0025                                                      |
| [ADR-0023](0023-proportionate-define.md)                         | Define in proportion to risk and size                                       | Accepted (2026-12-11)                                                   |
| [ADR-0024](0024-slack-parity.md)                                 | The Capture app brings in stand-ins as the Slack app does                   | Accepted (2026-11-30)                                                   |
| [ADR-0025](0025-capture-asks-search.md)                          | Capture asks Search about every new request                                 | Accepted (2026-12-01)                                                   |
| [ADR-0026](0026-stand-in-turn-timeout.md)                        | Each stand-in turn has its own timeout                                      | Accepted (2026-12-03)                                                   |
| [ADR-0027](0027-one-capture-teams-grow-into.md)                  | One Capture that a team grows into                                          | Accepted (2026-12-07)                                                   |
| [ADR-0028](0028-request-usage.md)                                | Each request records the model tokens spent on it                           | Accepted (2026-12-11)                                                   |
| [ADR-0029](0029-specs-name-no-way-to-build.md)                   | Specs name no way to build it                                               | Accepted (2026-12-09)                                                   |
| [ADR-0030](0030-a-standalone-requirements-tracker-first.md)      | Capture is presented first as a standalone requirements tracker             | Accepted (2026-12-11)                                                   |
| [ADR-0031](0031-two-trusts-capture-keeps.md)                     | Two trusts kept: a build result's address, and where exports go             | Accepted (2026-12-14)                                                   |
| [ADR-0032](0032-app-checks-with-deno.md)                         | The app builds with Bun, and checks and tests with Deno                     | Accepted (2026-12-14)                                                   |
| [ADR-0033](0033-gather-requesters-instead-of-repeats.md)         | A tool checks Capture first, and adds a requester instead of a repeat       | Accepted (2026-12-24)                                                   |
| [ADR-0034](0034-reservoir-one-list-from-many-machines.md)        | Reservoir: one list of requests from many machines, on a hub                | Accepted (2026-12-18), not built; amended by ADR-0042                   |
| [ADR-0035](0035-quick-agree.md)                                  | Quick Agree: an agent takes the owner's steps within limits                 | Proposed (2026-12-18)                                                   |
| [ADR-0036](0036-weekly-triage.md)                                | The weekly triage clears drafts by rule and shortlists the rest             | Proposed (2026-12-18)                                                   |
| [ADR-0037](0037-batch-actions.md)                                | Many actions from one file, in one locked run                               | Accepted (2026-12-22)                                                   |
| [ADR-0038](0038-reservoir-hub-cache-and-queue.md)                | The Reservoir hub runs Capture's request cache and a separate work queue    | Accepted (2026-12-23), partly built; see note below                     |
| [ADR-0039](0039-captures-reads-stay-unmarked.md)                 | Capture's reads stay unmarked, since each one saves output                  | Accepted (2026-12-24)                                                   |
| [ADR-0040](0040-amp-reaches-the-hub-on-the-capture-box.md)       | Amp reaches the hub on the capture Box, and Building is the stop-gap lock   | Accepted (2026-12-24), partly built; see note below                     |
| [ADR-0041](0041-reservoir-is-a-second-box-app.md)                | Reservoir is a second Box app, keeping one hub                              | Accepted (2026-12-26), not built; partly superseded by ADR-0042 (Y487)  |
| [ADR-0042](0042-reservoir-copies-two-independent-captures.md)    | Reservoir copies two independent Captures                                   | Accepted (2026-12-27), not deployed; see claims Y685–Y686 and Y712–Y715 |

ADR-0042 initially superseded ADR-0038's queue and writable hub, and ADR-0040's
Desk move (AMPROUTE (a) / Y194), heartbeat route (AMPBEAT (a)), and shared
queue. The remaining parts of each still stand. Y685 (a) and Y686 (a) replaced
the proposed local-only Building interpretation with a leased claim on Reservoir
that the source applies on its next send. Y712–Y715 (a) chose to extend
agent-exchange's queue, set a 60-minute lease with a report every 10 minutes,
give each builder and sender its own login, and keep a stale pickup reserved
with a durable record while reassignment is blocked. That claim list is not
built.

## Not recorded here, because the owner hasn't decided

- Bringing in extensions built outside Capture (#28).

ADR-0013, ADR-0017 and ADR-0019 each end with a question for the owner about a
reason that was never recorded.
