# ADR-0027: One Capture that a team grows into

## Status

Accepted (2026-12-07). The owner answered the twelve scope questions (CX1–CX12)
on 7 Dec 2026, in his portfolio manager thread. He then looked again at CX2 and
CX4 against his own rule ([The rule](#the-rule-capture-or-loop-exchange)) and,
at about 11:00 UTC the same day, changed both to (a) (CX2R and CX4R). This ADR
builds nothing itself: each decision is its own later change, and so is the
README rewrite. The State column under [Decisions](#decisions) says which are
built.

This ADR doesn't supersede [ADR-0025](0025-capture-asks-search.md): Capture
still asks Search itself.

## Context

The owner wants one Capture, and one set of Puddleworks products, that a team
grows into. There should be no "lite" Capture for a small team and another one
for the full loop. Harvester's README ("Where Harvester fits") sets out the
stages:

1. **One team** uses Capture and Factory.
2. **Several teams** add Search, for a view of what already exists.
3. **A second team adopts another's work**, and Harvester tracking begins.
4. **A platform team runs the full loop**, with Trace, Router (puddlerouter,
   through `@puddleworks/recipes`) and Dredge feeding in.

[ADR-001](ADR-001-three-separate-apps.md) already says Capture, Factory and
Distribution share no code, only versioned file contracts. So the question is
not how to split Capture's code. It is which of Capture's defaults assume stage
4 and get in the way at stage 1, and which work belongs in another product.

The stage-1 team here is a requester and a builder. They make small swamp
extensions with Factory, then publish them with Distribution or a plain
`swamp extension push`. They may use the CLI, the Capture app or Slack. They
have no puddlerouter, no Search and no other team.

This review went through every type, workflow, setting and default in the
manifest and README, and the code behind them.

### loop-exchange

The owner has agreed to split today's `@puddleworks/agent-exchange`, which hands
agreed Capture requests to Factory and Herdr agents through a Git exchange,
driven by router recipes ("hand #42 to factory", "pick up the last thing from
capture"). It becomes:

- **agent-exchange**: only the Git handoff mechanism (open, claim, close, list),
  with no knowledge of Capture.
- **loop-exchange**: the Puddleworks wiring between products. For now (CX8) that
  is only handing a Capture request to Factory, and its router recipes.
- Herdr specifics and Amp specifics, each in its own piece.

The split itself is written up separately ("Split agent-exchange: exchange,
loop-exchange, Herdr, Amp"). In this ADR, "Loop" means loop-exchange.

## The rule: Capture or loop-exchange

In the owner's words:

> A general rule is that stuff belongs in loop-exchange where it's about coms
> between capture and factory and in capture where it coule be used in
> stand-alone capture with an external factory or even swamp start

So each feature is tested with one question: **could a Capture running alone use
it, with someone else's factory, or with `swamp start` and no factory at all?**

- If yes, it stays in Capture, even when the loop is its main user.
- If it only makes sense as communication between Capture and Factory, it
  belongs in loop-exchange.

Two things follow:

- Capture's file contracts (`outcome-spec/v1` out, `build-result/v2` in) stay in
  Capture, because any factory can use them. What moves is the wiring that
  carries them between the two products.
- A feature about a third product, such as Search or puddlerouter, isn't
  communication between Capture and Factory. The rule keeps it in Capture when a
  Capture on its own can use it.

## What gets in the way at stage 1

These are the findings the decisions answer.

### 1. A spec is a recipe unless someone changes it from the CLI

`specKind()` (`extensions/models/_lib/domain/model.ts`) reads a missing `kind`
as `recipe` ([ADR-0021](0021-spec-kind.md)). Every new request starts with an
empty `recipe` block (`startingSpec` in `_lib/domain/recipe.ts`). A recipe spec
can't be proposed until its recipe has an example phrase with an answer.

The spec form that Slack and the Capture app share (`_lib/slack/spec_form.ts`)
always writes the recipe fields and has no Kind field. Releasing an app needs
`record_acceptance_test`, which neither the page nor Slack offers. So a team
that works in Slack or the app has to go to the CLI twice for every request.

`app` matches Factory's word for what it builds (Factory's README calls every
build an app, with or without a recipe), so it is the right name even for a
small extension.

### 2. A recipe is Released only on the outcome owner's router test

`record_router_test` records the outcome owner sending each agreed phrase
through puddlerouter. A recipe spec isn't Released without one, and without a
`build-result/v2` whose published recipe has every agreed phrase. Once item 1 is
fixed, a team that never writes a recipe never meets it.

### 3. Capture's own puddlerouter recipes make recipe sync install Capture

Capture ships `@puddleworks/capture-latest-requests` ("last 5 things in
capture") and, since 2026.12.06.1, three more for drafts, discussing and agreed
requests. It is labelled `puddlerouter-recipe`. `@puddleworks/recipes-sync`
pulls every labelled pack in its allowlist, `@puddleworks/*` is on that list by
default, and `allow:` can't remove it. So every desk that syncs recipes gets
Capture installed, and every sync upgrades it to the latest release.

### 4. Every new request asks Search, set up or not

`create_request` runs `swamp behavior run search find` for every new request
([ADR-0025](0025-capture-asks-search.md)), with `searchRegistry` on by default.
Until a `search` behavior exists, every request waits for a swamp run that
fails, records `registrySearch` with `ok: false`, and says on its page that
Search couldn't be asked.

### 5. The README and manifest describe Capture as stage 4

The manifest's description starts with "Every specification has a recipe". The
README puts recipes, router tests and puddlerouter first, and doesn't mention
app specs until halfway down.

### Checked and fine as they are

Each of these is off until someone sets it up, or helps a small team too:
stand-in agents (blank by default), agent spec review (runs only when invoked),
the Slack app and Capture app (each set up separately), program intake
(`capture-log-request`, `sourceRef`, `requester`, `transfer_ownership`,
`close_as_duplicate`), the requested phrase and its `R1` criterion (only when
raised with a `phrase`), risk and size
([ADR-0023](0023-proportionate-define.md)), and effects (a missing value counts
as `write`).

## Decisions

| Question | About                                   | The owner's answer    | State   |
| -------- | --------------------------------------- | --------------------- | ------- |
| CX1      | What kind a new spec is                 | (a)                   | Decided |
| CX2      | Router test as a recipe's release rule  | (a) keep in Capture   | Decided |
| CX3      | Capture's own puddlerouter recipes      | (e) keep in Capture   | Decided |
| CX4      | Asking Search about every new request   | (a) keep in Capture   | Built   |
| CX5      | How the README and manifest describe it | (a)                   | Decided |
| CX6      | A read contract for requests            | (a)                   | Built   |
| CX7      | Record this ADR                         | (a)                   | Decided |
| CX8      | What loop-exchange covers               | (a), for now          | Decided |
| CX9      | Dredge's release-loop workflow name     | (a) `release-gaps`    | Decided |
| CX10     | Names of the handoff router recipes     | (a)                   | Decided |
| CX11     | PASS/FAIL review files                  | (a) stop writing them | Decided |
| CX12     | Which agent runs reviews and stand-ins  | (a) herdr-agent       | Decided |

### CX1. Every surface can switch a spec to an app, and release one

- Every request still starts as a recipe. The owner said on 5 Dec, in the
  Capture product scope thread: "1 They all start as recipes". A stored spec
  with no `kind` still reads as `recipe`, so nothing already saved, hashed or
  agreed changes, and `outcome-spec/v1` doesn't change.
- The shared spec form in Slack and the Capture app gains a Kind choice, so
  someone can switch a request to an app later, and it hides the recipe fields
  for an app.
- Slack and the Capture app gain a "Record acceptance test" step for the outcome
  owner, so an app is released without the CLI.
- Later (#131): a Capture used only as a requirements tracker, with no
  puddlerouter, can set `newSpecKind: app` on the requests behavior, so its new
  requests start as apps. The default stays `recipe`, so every request on a desk
  that doesn't set it still starts as a recipe, as the owner decided. A request
  raised with a phrase starts as a recipe either way.

Rule: Capture. Any Capture uses it.

Not chosen: (b) only a Kind field, with no acceptance test step; (c) read a
missing `kind` as `app`, which would break stored recipe requests and their
hashes.

### CX2. The router-test release rule stays in Capture

A recipe spec is still released on the outcome owner's router test, and on the
check that the published recipe in the `build-result/v2` has every agreed phrase
and the agreed `whenEmpty`. Both stay in Capture, unchanged. After CX1 they
apply only to recipe specs.

The owner first wrote "CX2 belongs in loop-exchange", read as (b), moving the
rule to loop-exchange. He changed it to (a) (CX2R) after it was checked against
his rule: the router test is about puddlerouter, not communication between
Capture and Factory, and the published-recipe check reads the `build-result/v2`
any factory writes. A Capture running alone, with someone else's factory
publishing a recipe, uses both.

Rule: Capture.

Not chosen: (b) move to loop-exchange; (c) move to a separate add-on.

### CX3. Capture's own puddlerouter recipes stay in Capture

"Last 5 things in capture" and the three status recipes added in 2026.12.06.1
stay in Capture, with the `puddlerouter-recipe` label.

Rule: Capture. They answer questions about Capture's own requests, and any
Capture with puddlerouter can use them.

Cost, accepted: recipe sync keeps installing Capture on every desk that syncs,
and upgrading it on each sync.

### CX4. Capture asks Search only when Search is installed

`create_request` still asks Search about every new request, as
[ADR-0025](0025-capture-asks-search.md) says, but only when a Search behavior
exists in the repository. When none does, Capture records that Search isn't set
up and the page shows nothing about it. "Search couldn't be asked" stays for a
Search that is installed but fails, times out or answers in another format.
`searchRegistry` stays on by default.

Built in #88: swamp answers a missing behavior with exit code 1 and
`{"code": "model_not_found"}`. Capture records that as `registrySearch` with
`ok: false` and `setUp: false`, and the page leaves out "In the registry". Any
other failure keeps `setUp` absent and says Search couldn't be asked.

The owner first chose (b), moving the Search call to loop-exchange. He changed
it to (a) (CX4R) after it was checked against his rule: Search isn't
communication between Capture and Factory, a Capture running alone can use it,
and the growth path puts Search at stage 2, before any loop.

Rule: Capture.

Still to check when this is built: how Capture tells "no such behavior" apart
from other swamp failures. Until it can, the failed swamp run costs about a
second per new request.

Not chosen: (b) move to loop-exchange; (c) turn `searchRegistry` off by default;
(d) keep it as it is.

### CX5. Describe Capture in stage order

The README and manifest lead with what stage 1 needs: raise, discuss, agree,
record a build, acceptance test. A "Grow into it" section says what to turn on
at each stage. The manifest stops saying "Every specification has a recipe". The
owner added: make sure no work that belongs in loop-exchange is put in Capture.
[What Capture keeps and what moves](#what-capture-keeps-and-what-moves) is that
check. The rewrite is later work.

### CX6. A versioned read contract for requests

Capture publishes a versioned format for a list of requests and for one request,
as it does for its other contracts: a document, a JSON Schema and an example.
`list_requests` and `get_request` write it. It includes, for each request, its
number, title, status, when it last changed, its agreed version and when that
was agreed, and `list_requests` gains `changedSince` so a reader can poll.

Built for #92: [capture-request/v1](../contracts/capture-request-v1.md) and
[capture-request-list/v1](../contracts/capture-request-list-v1.md) each have a
document, JSON Schema and example, included in the package. Existing output
resource names and flat fields stay; format markers and agreement metadata are
additions. `changedSince` compares instants strictly after the cutoff, before
the list limit. Readers accept additional fields and refuse unknown format
versions. Polling has no new cursor, pagination or removal feed; its limits are
part of the list contract. Moving external readers is separate work.

loop-exchange reads Capture only through it, in place of the `swamp data query`
on Capture's stored `request` resources it inherits from agent-exchange. That
query breaks ADR-001, skips Capture's rules on who may read what, and breaks
silently when Capture's storage changes. Dredge and Trace move to it later.

Rule: Capture. Any reader can use it.

### CX7. This ADR

Updated with these answers and the agent-exchange split, and committed.

### CX8. loop-exchange covers only the handoff, for now

loop-exchange covers handing a Capture request to Factory and the router recipes
for that, and nothing else for now.

### CX9. Dredge's workflow becomes `release-gaps`

In its next release, Dredge renames its release-loop workflow to `release-gaps`,
matching its "Desk release gaps" report. This is Dredge's change; nothing in
Capture changes.

### CX10. The handoff recipes are named for loop-exchange

The router recipes become `loop-exchange-hand` and `loop-exchange-pick-up`, with
the same phrases ("hand #42 to factory", "pick up the last thing from capture").

### CX11. No PASS/FAIL review files

Capture's spec reviews no longer leave PASS/FAIL verdict files, and Nightwire
stops showing Capture reviews. Capture's own code writes none today: they are
written by agent-exchange's `invokeAndParse` when a reviewer template answers
`@puddleworks/capture-review-spec`. So the change is in the agent behavior, not
Capture. The review stays on the request, through `record_review`, as now.

### CX12. Reviews and stand-ins run through herdr-agent

Capture's reviewer and stand-in agents run through the new herdr-agent. Capture
takes the agent behavior by name, and calls its `invokeAndParse` with `prompt`,
`tags` and, for a stand-in, `wallTimeoutMs`. herdr-agent needs that method with
those inputs; Capture's README then names it beside `@mgreten/cli-agent`.

## What Capture keeps and what moves

A search of Capture's models and workflows found no handoff, exchange, Herdr or
Nightwire code today, so nothing has to be taken out of Capture for the split.
The list below is the check against the rule for each piece, so none is added
later in the wrong place.

**Capture keeps:**

| Piece                                                              | Why, under the rule                                               |
| ------------------------------------------------------------------ | ----------------------------------------------------------------- |
| Requests, people, discussion, specs, proposing, agreeing, revising | Capture's own job                                                 |
| Spec kind, the form's Kind choice, the acceptance test step (CX1)  | Any Capture                                                       |
| `export_outcome_spec` and `outcome-spec/v1`                        | Any factory reads it                                              |
| `record_build_result`, `build-result/v2` and `start_building`      | Any factory writes it; recording it isn't the handoff             |
| The read contract, `list_requests` and `get_request` (CX6)         | Any reader                                                        |
| `capture-log-request`, `transfer_ownership`, `close_as_duplicate`  | Any program that logs requests                                    |
| Capture's own puddlerouter recipes (CX3)                           | About Capture's own requests                                      |
| The router-test release rule and published-recipe check (CX2)      | Any Capture releasing recipes, with any factory                   |
| Asking Search about new requests, when it is installed (CX4)       | Any Capture with Search                                           |
| Stand-ins, `capture-review-spec`, `record_review`                  | Any Capture; the agent behavior is the repository's choice (CX12) |
| The Slack app, the Capture app and the page                        | Any Capture                                                       |

**loop-exchange takes:**

| Piece                                                                                                    | Why                                                |
| -------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Handing an agreed request to Factory: export the outcome spec, open the handoff                          | Communication between Capture and Factory          |
| Picking up the newest handoff, or the latest agreed request with none                                    | The same                                           |
| `loop-exchange-hand` and `loop-exchange-pick-up` (CX10)                                                  | The handoff's recipes                              |
| Recording a handed-off build back in Capture, if it is done automatically, through `record_build_result` | The return leg; Capture never watches the exchange |

**agent-exchange keeps** only the Git handoff mechanism, which knows nothing of
Capture.

Two more pieces were checked against the rule and stay in Capture: the
router-test release rule with the published-recipe check (CX2), and asking
Search about new requests (CX4). So loop-exchange stays handoff only, as CX8
says.

## What Capture exposes for loop-exchange

loop-exchange works from outside, through Capture's methods and file contracts,
never by reading Capture's stored data.

| loop-exchange needs to                 | Capture has today                                                            | Capture adds                                                |
| -------------------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------- |
| List and read requests, notice changes | `list_requests`, `get_request`, with the CX6 v1 contracts and `changedSince` | Nothing; external readers still need to adopt them          |
| Hand an agreed spec on                 | `export_outcome_spec` (`outcome-spec/v1`)                                    | Nothing                                                     |
| Record a build                         | `record_build_result` (`build-result/v2`)                                    | Nothing                                                     |
| Act as someone                         | `as` on every method                                                         | Nothing; it acts as a named account or the desk's requester |

## Consequences

**Good:**

- A requester and a builder can take a request from raised to Released in Slack
  or the Capture app, switching it to an app, without puddlerouter or the CLI.
- Nothing is split or forked: the loop's features stay in one Capture, and the
  wiring between Capture and Factory lives in loop-exchange, through contracts
  only.
- loop-exchange stops reading Capture's storage.
- `outcome-spec/v1`, `build-result/v2` and `search-result/v1` don't change, and
  stored specs and hashes are untouched.

**Trade-offs:**

- Recipe sync still installs and upgrades Capture on every syncing desk (CX3).
- A new read contract to keep, with tests in Capture and loop-exchange.
- Spec-form and step changes in both Slack and the Capture app.
- A request for an app starts as a recipe, so someone switches it to an app in
  the form before it can be proposed without a recipe.
