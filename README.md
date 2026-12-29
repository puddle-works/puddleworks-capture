# puddleworks-capture

Capture is a requirements tracker that runs inside
[swamp](https://github.com/swamp-club/swamp). Someone asks for something. The
person who asked and the people who will build it discuss it in one place, write
down what "done" looks like, and agree it. Capture keeps the whole record: the
request, the discussion, every version of the spec, who agreed to what and when.
The agreed spec can be exported as Markdown or JSON for whoever does the work.

Capture works on its own. It needs no factory, no puddlerouter, no Search and no
Slack. Each of those is an optional add-on for when a team grows into it (see
[Grow into it](#grow-into-it-optional-add-ons)). It is free and open source
(MIT), published on the swamp registry as `@puddleworks/capture`.

## What Capture does

Each request moves through these steps. The request page shows where it is and
what each person can do next.

| Step                    | What happens                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| **Draft**               | Someone raises a request. No one else takes part until they submit it.                      |
| **Being discussed**     | They submit it. Builders join, ask questions and write the spec.                            |
| **Ready for agreement** | A builder proposes the spec. Reviewers can ask for changes.                                 |
| **Agreed**              | The person who asked agrees to that version. The agreed spec is locked and can be exported. |
| **Building**            | A builder marks that work has started, or records what was delivered.                       |
| **Released**            | The person who asked has tried what was built and says it does what was agreed.             |

A request can also be **withdrawn** by the person who asked, or **declined**. An
agreed spec can be revised, with a reason, which starts a new version.

People have roles on each request:

- The **outcome owner** is the person who asked. They submit, agree, withdraw
  and say whether the result works.
- **Builders** join requests, write the spec and record what was built.
- **Reviewers** ask questions and can ask for changes before agreement.
- **Observers** follow along.

A spec says what is needed, never how to build it: the problem, the outcome
wanted, what is in and out of scope, constraints, assumptions and acceptance
criteria. A larger or riskier request can also say its security needs,
approvers, environment and operational expectations (see
[Define in proportion](#define-in-proportion-risk-and-size)).

## Set it up as a requirements tracker

You need swamp installed and a swamp repository (`swamp init`). Then:

```bash
swamp extension pull @puddleworks/capture
swamp behavior create @puddleworks/capture/requests capture \
  --global-arg defaultAs=olive@example.com \
  --global-arg newSpecKind=app --global-arg searchRegistry=false
swamp behavior run capture add_person --input email=olive@example.com \
  --input name="Olive Owner"
swamp behavior run capture add_person --input email=bea@example.com \
  --input name="Bea Builder" --input builder=true
swamp behavior create @puddleworks/capture/web viewer
swamp behavior run viewer serve --input port=3002   # until Ctrl-C; open http://127.0.0.1:3002
```

The two settings make it a plain tracker:

- `newSpecKind=app` starts each request with a general spec, judged on its
  acceptance criteria and shown as **General requirements**. Left out, each
  request starts as a puddlerouter recipe, which needs example phrases before it
  can be proposed (see [A general spec](#a-general-spec-not-a-recipe)).
- `searchRegistry=false` stops Capture asking a Search behavior about each new
  request. Left on with no Search installed, each request just logs that Search
  isn't set up.

`defaultAs` is who acts when a command doesn't say (`--input as=<email>`). Every
person who takes part must be in the people list; `builder=true` lets them
build. The viewer is a read-only page of every request on your machine. For a
page where each person signs in and takes their own steps, use the
[Capture app](#the-page-in-the-swamp-dashboard-prototype).

If you work alone, you are both the outcome owner and the builder, and that
works: you write the spec yourself and agree it. Two add-ons help: stand-in
agents, which play the other side of the discussion, and an agent reviewer. Both
need an agent behavior and a little setup; see
[Stand-in agents](#stand-in-agents) and
[Have an agent review the spec](#have-an-agent-review-the-spec). The outcome
owner can't review their own request, so a review always needs someone else on
the people list.

## Track a request from start to finish

Olive asks for something, Bea builds it:

```bash
# Olive raises a request and submits it for discussion
swamp behavior run capture create_request --input title="Login times out on slow wifi" \
  --input description="Staff on the shop floor can't sign in."
swamp behavior run capture submit --input id=1

# Bea joins, and they discuss it
swamp behavior run capture join_request --input id=1 --input as=bea@example.com
swamp behavior run capture post_message --input id=1 --input as=bea@example.com \
  --input kind=comment --input body="Which devices does this happen on?"
swamp behavior run capture post_message --input id=1 \
  --input kind=comment --input body="The stockroom tablets."

# Bea writes the spec and proposes it
swamp behavior run capture edit_specification --input id=1 --input as=bea@example.com \
  --input 'specification={"problemStatement":"Sign-in times out on slow wifi.","desiredOutcome":"Staff can sign in on the stockroom tablets.","scope":{"in":["Sign-in page"],"out":["Sign-up"]},"constraints":[],"assumptions":[],"acceptanceCriteria":[{"id":"AC1","text":"Sign-in works on a throttled 3G connection"}],"effects":{"kind":"write","changes":["Changes how long the sign-in page waits"]}}'
swamp behavior run capture propose --input id=1 --input as=bea@example.com

# Olive agrees to version 1, and exports it for whoever does the work
swamp behavior run capture agree --input id=1 --input version=1
swamp behavior run capture export_outcome_spec --input id=1 \
  --input format=markdown --input out=login-timeout.md
```

A message can be a `comment`, a `question` or a `decision`. An open question
must be resolved (`resolve_question`) before the spec can be agreed. Each
request has a number, so `id=1` means request #1. Every command and its inputs
are listed by `swamp behavior type describe @puddleworks/capture/requests`.

The same steps are buttons in the Capture app and in Slack, for teams that would
rather not use the command line.

## Finish a request

Agreeing is the hand-off: Capture writes the agreed version as an outcome spec,
and the request stays **Agreed**. A builder can mark it **Building** when work
starts (`start_building`).

When the work is done, the builder records what they delivered: a version label
the outcome owner will recognise, with an optional link (such as a pull request
or the deployed page) and a note. The request moves to **Building**. Then the
outcome owner tries that version and records how each acceptance criterion came
out, and once every one passed the request is **Released**:

```bash
# Bea delivers version 1.0 of request #1
swamp behavior run capture record_delivery --input id=1 --input as=bea@example.com \
  --input version=1.0 --input link=https://example.com/pull/42 \
  --input note="Live on the stockroom tablets"

# Olive tries it and records each criterion
swamp behavior run capture record_acceptance_test --input id=1 --input version=1.0 \
  --input 'results=[{"criterionId":"AC1","outcome":"passed"}]'
```

A criterion that `failed`, or isn't in the test, keeps the request in Building,
and the request page says what still stops its release. A newer delivery takes a
Released request back to Building until it is tried. Each delivery needs a
version label of its own: a label already used on the request, such as one the
outcome owner tested, is refused unless it is the same delivery again, so a test
never counts for something it didn't try. Only builders record a delivery, and
the outcome owner only if the people list marks them a builder. This works for
general specs (`newSpecKind=app`). A recipe spec is released only on a build
result, as below.

With a factory, the factory's `build-result/v2` file takes the place of the
delivery: it is recorded with `record_build_result`, and the outcome owner's
acceptance test of the version it published releases the request. The same rule
applies: a build result whose published version was already used on the request
for something else is refused. See
[Record what was built](#record-what-was-built).

## Grow into it: optional add-ons

Start with the tracker above, and turn these on when you need them. None is
needed for the others.

| Add-on                           | What it gives you                                                                  | Read                                                                                                                                        |
| -------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| The Capture app                  | The page in the swamp dashboard, where each signed-in person takes their own steps | [The page in the swamp dashboard](#the-page-in-the-swamp-dashboard-prototype)                                                               |
| Slack                            | Each request discussed in its own Slack thread, with a button for each step        | [Discuss requests in Slack](#discuss-requests-in-slack)                                                                                     |
| A factory                        | Agreed specs handed to a factory, and its builds recorded as Building and Released | [Hand an agreed spec to a factory](#hand-an-agreed-spec-to-a-factory), [Record what was built](#record-what-was-built)                      |
| Recipes and puddlerouter         | Specs for chat phrases answered without a model, released on a puddlerouter test   | [Every recipe spec has a recipe](#every-recipe-spec-has-a-recipe), [Ask puddlerouter what's in Capture](#ask-puddlerouter-whats-in-capture) |
| Search                           | Each new request checked against what already exists in the swamp registry         | [Capture asks Search](#capture-asks-search-about-every-new-request)                                                                         |
| Stand-in agents and agent review | An agent plays the other side when one person asks and builds, or reviews a spec   | [Stand-in agents](#stand-in-agents), [Have an agent review the spec](#have-an-agent-review-the-spec)                                        |
| Requests from other tools        | A program logs requests on someone's behalf, once each                             | [Log requests from a program](#log-requests-from-a-program)                                                                                 |
| Model tokens per request         | What agents spent on each request, on its page                                     | [Model tokens spent on a request](#model-tokens-spent-on-a-request)                                                                         |
| Several machines, one list       | Planned, not built: every machine's shared requests in one list on a hub           | [Several machines, one list](#several-machines-one-list-reservoir-planned)                                                                  |

Capture is one of three separate Puddleworks applications: Capture, Factory and
Distribution. Each runs alone and can be swapped out. They share no code, only
versioned file contracts: Capture writes `outcome-spec/v1` and reads
`build-result/v2`, so any factory that speaks them works. See
[ADR-001](docs/adr/ADR-001-three-separate-apps.md),
[ADR-0027](docs/adr/0027-one-capture-teams-grow-into.md) for how a team grows
from a tracker to the full loop, and
[ADR-0030](docs/adr/0030-a-standalone-requirements-tracker-first.md).

## How it works

Capture is the swamp extension `@puddleworks/capture`
([ADR-003](docs/adr/ADR-003-capture-swamp-extension.md)): requests and people
live in swamp data, every change is a behavior method, and a small read-only
page shows them. Its code is in `extensions/models/` and `web/`. It replaced a
Node app ([ADR-002](docs/adr/ADR-002-capture-standalone.md),
[plan](docs/architecture/standalone.md)), now retired. Capture never imports
Factory or Distribution; `tests/independence_test.ts` fails if it does.

### What's in the extension

| Type                                          | What it does                                                          |
| --------------------------------------------- | --------------------------------------------------------------------- |
| `@puddleworks/capture/requests`               | The people list and every request, and the methods that change them   |
| `@puddleworks/capture/web`                    | `serve`: the read-only page on 127.0.0.1                              |
| `@puddleworks/capture` (app)                  | The page in the swamp dashboard, taking steps as the signed-in person |
| `@puddleworks/capture-app-step` (workflow)    | One Capture app step, as the person signed in to swamp serve          |
| `@puddleworks/capture/slack`                  | `serve`: each request discussed in its own Slack thread               |
| `@puddleworks/capture-log-request` (workflow) | Logs a request from a program, once per `sourceRef`                   |
| `@puddleworks/capture-review-spec` (workflow) | Has an agent review the spec up for agreement                         |
| `@puddleworks/capture-stand-in` (workflow)    | A stand-in agent's turn when one person is requester and builder      |
| `@puddleworks/capture-latest-*` (workflows)   | puddlerouter recipes listing your latest requests                     |
| `@puddleworks/capture-triage` (workflow)      | Runs a file of actions on requests in one locked run                  |
| `@puddleworks/capture-triage-*` (workflows)   | puddlerouter recipes on what came of the last such run                |

`appUrl` (default `http://127.0.0.1:3002`) is where the page is served; exported
outcome specs link to `<appUrl>/requests/<id>`.

### The read-only page

The page is for people to look at. `serve` renders it as HTML on the server, and
it answers no request data as JSON, so there is no API to script against. The
viewer is your machine's own view of every request, drafts included. It has no
sign-in and shows the same page to whoever opens it. It answers only on
127.0.0.1 and refuses requests made from other sites, so no one on your network
can open it, but any person or program on the machine can. That is the same
trust as running swamp in the repository: anyone who can do that can already
read every request, drafts included, with `swamp data query`, which reads the
data as saved, or with `get_request` and any `as`, since a method has no sign-in
(see [Who acts](#who-acts)). Capture's rules, such as a draft being its outcome
owner's alone, apply to what each person may do through the methods, the Capture
app and Slack, not to the viewer. For a page that shows each person only what
they may see, use the Capture app under `swamp serve`, which acts as the
signed-in person.

### The page in the swamp dashboard (prototype)

The same page also ships as a Swamp app, `@puddleworks/capture`, in
`extensions/apps/capture/`. It shows in `swamp dashboard` and under
`swamp serve`, with no `serve` method running, and needs a Swamp release with
apps support (20261124 or later). Enable it after pulling the extension:

```bash
swamp extension pull @puddleworks/capture
swamp app approve @puddleworks/capture   # shows what it asks for, then enables it
swamp dashboard                          # Apps → Capture
```

Under `swamp serve --dashboard`, approving needs `admin` on
`access:swamp/app-approval`. The app reads as the person viewing it, so a viewer
needs `read` on the app and on the requests behavior's data:

```bash
swamp access grant create --subject group:ops --allow read --on 'access:swamp/apps/@puddleworks/capture'
swamp access grant create --subject group:ops --allow read --on 'data:capture'
```

Without the first, the app isn't listed and its address says it isn't available.
Without the second, it opens and shows serve's refusal.

It asks for `data:read` and one workflow, `@puddleworks/capture-app-step`, and
no methods. It reads the people list and requests of one requests behavior with
`data.query`, and reads them again when `data.subscribe` says they changed. It
picks the behavior when it opens: the one named `capture`, or else the first by
name that has people; reload the app after adding the first person.

**It acts as whoever is signed in to swamp serve.** Give each person their serve
login in the people list: the `user:<id>` serve records as who started a run.
With token sign-in the id is the token's username (`user:alice`); with OAuth it
is the OAuth `sub`, not a name. Someone not set up yet who opens the app is told
the exact login to set:

```bash
swamp behavior run capture update_person --input email=olive@example.com \
  --input principal=user:alice
```

Each step the app takes is a run of `@puddleworks/capture-app-step`. Serve
records who started a run, and the workflow passes that login
(`run.initiatedBy`) to Capture, which finds the person with it. No input names
who acts, so nothing the app sends can make it act as someone else. A login on
no one in the list, or no login at all, is refused, and so is the local
dashboard, where swamp lets apps run nothing. A login belongs to one person, and
never to a stand-in agent. Taking steps needs `run` on the workflow as well:

```bash
swamp access grant create --subject group:ops --allow run --on 'workflow:@puddleworks/capture-app-step'
```

Don't give app users `run` on the requests behavior (`model:capture`): with it
they can run any of its methods directly, `app_step` included, naming anyone
with `as` or `principal`. Steps work only with the behavior named `capture`. A
step that loses its connection may still have been taken, so check the page
before taking it again. When one person is both requester and builder, a
stand-in agent takes its turn after their step, as in Slack (see Stand-in
agents).

As in the Slack app, a request shows each person the buttons for their steps:
Submit, Propose (once the spec is ready), Agree, Ask for changes, Withdraw,
Join, Edit spec, Start building, Record build, and Record router test or Record
acceptance test, with a **Mark answered** button on open questions and a reply
box. The list has **Raise a request**, which logs a draft. Agree names the
version on screen, so a page left open can't agree to a newer one. Record build
takes only the build result's JSON, for that request, or an https URL, never a
path on the machine. Any other step Capture would allow is named, to take with
`swamp behavior run`. The list shows the requests waiting on you, and **Recent
changes** the latest Agreed, Building and Released, and failed router tests, as
the Slack app posts them.

The outcome owner's test of a published build is a form, the same in Slack and
the app. It has one line for each agreed example phrase (a recipe's router test)
or acceptance criterion (an app's acceptance test). Each line needs an outcome
before the test can be saved: answered, answered after a yes or not answered for
a phrase, passed or failed for a criterion. A note is optional. The version
tried starts as the one the build published, and you can change it. In Slack a
form holds at most 49 lines; a longer test is recorded with `record_router_test`
or `record_acceptance_test`.

On the local dashboard there is no login, so you choose who you are under
**Viewing as**. That only shows your steps, with the `swamp behavior run`
command that takes each one; anyone can pick anyone, as with `as`. As on the
served page, everyone who can open the app sees every request and everyone's
email.

**It sends nothing to any site.** Capture holds people's emails, so the app
calls no external site and loads nothing from one. Swamp lets an app send what
it reads to any https site, so the app's page sets its own policy,
`connect-src 'none'; img-src data:`, which the browser applies as well as
swamp's. The app talks to swamp only over the dashboard's message port. A link
in a request, such as a build's pull request, opens in a new tab when you follow
it, and only an https link opens. `tests/app_test.ts` fails if the app asks for
more than `data:read`, if that policy loosens, or if its code, or the shared
page code it bundles, calls a site or navigates away. The policy also blocks the
hot-reload socket of `swamp app dev`, so reload by hand there.

### Who acts

Every method acts as one person in the people list: `--input as=<email>`, or the
behavior's `defaultAs` when `as` is left out. Their role on the request decides
what they may do, as before: the outcome owner submits, agrees, withdraws and
exports; builders join open requests, write the specification and record what
they built; reviewers ask questions and ask for changes; observers read.
Agreeing waits until every question is resolved. Agreeing is the hand-off: it
writes the agreed version as an `outcomeSpec` document (`outcome-spec-<id>`) for
the builder, and the request stays Agreed. A method has no sign-in, so anyone
who can run swamp in the repository can act as anyone on the list; only the
Capture app, under swamp serve, acts as the signed-in person.

```bash
swamp behavior run capture create_request --input title="Weekly stock counts" \
  --input description="We copy counts from paper every Friday." --input idempotencyKey=turn-3f9a
swamp behavior run capture list_requests --input scope=available --input as=bea@example.com
swamp behavior run capture join_request --input id=12 --input as=bea@example.com
swamp behavior type describe @puddleworks/capture/requests --json   # every method and its inputs
```

Every request has a number: #1 for the first, then one more for each, so people
can say which one they mean. The page shows it before the title, and every
method's `id` takes the number (`12` or `#12`) as well as the request's id, as
does the page's address (`/requests/12`). Requests saved before numbers get
theirs, oldest first, on the next `create_request` or `import`.

### A general spec, not a recipe

A spec is one of two kinds. A general spec, shown as **General requirements**,
is judged on its acceptance criteria, so it suits any requirement: a fix to a
login page, a CRM, a compliance evidence pack. It is stored as `kind: app`, the
word Factory uses for everything it builds, so outcome specs read the same with
or without a factory. Either way, the request and its spec live in swamp. A
recipe spec (`kind: recipe`) is for the puddlerouter add-on: see
[Every recipe spec has a recipe](#every-recipe-spec-has-a-recipe).

Every request starts as a recipe unless the requests behavior's `newSpecKind`
setting says `app`, which suits a Capture with no puddlerouter:

```bash
swamp behavior edit capture # set newSpecKind: app
```

With it, each new request starts with a general spec, so it is proposed on its
acceptance criteria with no recipe. A request raised with a phrase, such as one
puddlerouter logs, still starts as a recipe, because a recipe answers that
phrase. Specs already written keep their kind.

In Slack and the Capture app, choose **General requirements, released on the
acceptance test** under Kind in the spec form: the recipe fields disappear and
aren't needed, and choosing **A recipe** brings them back. A recipe already
written is kept when you switch. From the command line, set `kind` to `app`:

```bash
swamp behavior run capture edit_specification --input as=bea@example.com \
  --input id=12 --input 'specification={"kind":"app", "problemStatement":"…", …}'
```

A general spec:

- needs no recipe to be proposed, and isn't held to a requested phrase, which
  only a recipe answers. Everything else (problem, outcome, scope, acceptance
  criteria) is needed as before;
- is released on the outcome owner's acceptance test, not a router test. Once a
  build is published, the outcome owner tries that version and records how each
  agreed acceptance criterion came out:

```bash
swamp behavior run capture record_acceptance_test --input as=olive@example.com \
  --input id=12 --input version=2026.12.01.1 \
  --input 'results=[{"criterionId":"AC1","outcome":"passed"},{"criterionId":"AC2","outcome":"failed","note":"Took three minutes"}]'
```

Each `outcome` is `passed` or `failed`, with an optional `note`. Only the
outcome owner can record one, and only for the current build's published
version. It is Released when that version is published and the latest test
passed every agreed criterion; a criterion left out counts as not tried, and a
failing retest takes it back to Building. The build result needs no `examples`
or `recipe`.

`kind` is part of what is agreed, so it changes the spec hash, and changing it
after agreement takes a new version. A spec without one is a recipe spec, as
every spec was before, so older specs read, hash and export exactly as they did.
An `edit_specification` that leaves it out keeps the one already there. The
outcome spec stays `outcome-spec/v1` and carries it as the optional
`specification.kind`; the Markdown has a Kind section in place of the Recipe.
See [ADR-0021](docs/adr/0021-spec-kind.md).

### Revise an agreed spec, with a reason

When a builder learns that an agreed spec needs to change, they can upload the
revised spec to the same request, with a short reason, for the outcome owner to
agree. `revise_specification` does it in one step: it revises the request if it
is agreed, building or released, saves the next version with the reason as its
`changeSummary`, and proposes it. The outcome owner or a builder may run it.

```bash
swamp behavior run capture revise_specification --input as=bea@example.com \
  --input id=12 --input outcomeSpec=specs/stock-counts.outcome-spec.json \
  --input reason="The owner now wants counts from the second stockroom too."
```

Give the spec as `outcomeSpec`, an edited `outcome-spec/v1` file for this
request (a path, https URL, JSON text or object; only its `specification` is
used, and its `request.id` must be this request's), or as `specification`, as
`edit_specification` takes it. `basedOnVersion` is the version the change starts
from, and defaults to the file's `specification.version`; if a newer version
exists it is refused, so a change made to an old copy isn't proposed over a
newer one. If the spec isn't ready or questions are open, the proposal is
refused and nothing changes.

The reason shows on the version, next to its agreement and in the history, with
what changed from the version before. Once agreed, the outcome spec carries it
as the optional `specification.changeSummary`, and the Markdown says it under
the title.

### Reads or writes

A specification can also say whether the outcome only reads, or changes things,
and what it changes, so whatever acts on it knows whether to ask first. It is
part of what is agreed, so changing it after agreement takes a new version.

```json
"effects": {
  "kind": "write",
  "changes": ["deletes merged git branches", "removes git worktrees"]
}
```

`effects` is an object with both fields. `kind` is `read` or `write`. `changes`
is a list of up to 50 short strings, each naming one thing the outcome changes,
in plain words: what it changes, such as "deletes merged git branches", not how.
It is needed for `write` and must be empty for `read`, as in
`"effects": {"kind": "read", "changes": []}`. A plain string such as
`"effects": "reads"` is refused. It is optional, and a spec without it counts as
`write`, so a missing field is never taken as safe. An `edit_specification` that
leaves it out keeps the one already there. The exported `outcome-spec/v1`
carries it as the optional `specification.effects`, the Markdown has a "Reads or
writes" section, and the page shows it with the spec.

### Define in proportion: risk and size

A small, harmless request shouldn't need the same paperwork as one that touches
customer data. A specification can say how risky it is and how big, and how much
it must say follows from that:

```json
"risk": "low",
"complexity": "small"
```

`risk` is `low`, `medium` or `high`, and `complexity` is `small` or `large`.
They are said together, or not at all.

A low-risk, small spec still gives every field, but only the acceptance criteria
and `effects` need to be filled in. This one can be proposed as it is:

```bash
swamp behavior run capture edit_specification --input id=3 --input as=bea@example.com \
  --input 'specification={"kind":"app","risk":"low","complexity":"small","problemStatement":"","desiredOutcome":"","scope":{"in":[],"out":[]},"constraints":[],"assumptions":[],"acceptanceCriteria":[{"id":"AC1","text":"The weekly stock list shows the second stockroom"}],"effects":{"kind":"read","changes":[]}}'
```

| Risk and size               | Needs before it can be proposed                                                                   |
| --------------------------- | ------------------------------------------------------------------------------------------------- |
| Neither said                | The full spec, as before: problem, desired outcome, scope and acceptance criteria                 |
| Low and small               | Only acceptance criteria and effects (whether it reads or writes), which the outcome owner agrees |
| Low and large               | The full spec, and effects                                                                        |
| Medium or high, either size | The full spec, effects, and `security`, `approvers`, `environment` and `operationalExpectations`  |

The four that higher risk needs are plain words:

```json
"security": ["Reads stock levels only; no customer data"],
"approvers": ["Ian from IT"],
"environment": "The stockroom Mac, with the stock vault",
"operationalExpectations": ["Olive is told when a weekly run fails"]
```

`security`, `approvers` and `operationalExpectations` are lists, and
`environment` is text. Approvers are recorded, not asked: Capture doesn't wait
for them. A recipe spec still needs its recipe whatever its size, as that is
what it is released on. The outcome owner agrees every spec, as before.

All six are part of what is agreed. The spec hash covers the whole spec, so
changing any of them changes the hash, and a build result whose hash was worked
out from a spec without them is refused. A spec that says none of them hashes as
it did. An `edit_specification` that leaves one out keeps the one already there,
so Slack's spec form, which doesn't show them, doesn't drop them. The outcome
spec stays `outcome-spec/v1` and carries them as optional `specification`
fields. The Markdown has a "Risk and size" section and one for each of the four
that is set, and the page shows them with the spec. See
[ADR-0023](docs/adr/0023-proportionate-define.md).

### New extension, or an update to one

A spec can say whether building it makes a new extension or updates one that is
already published, and which. A factory can then send an update to that
extension's own factory instead of starting a new one.

```json
"change": { "kind": "update", "extension": "@puddleworks/stock-counts" }
```

`kind` is `new` or `update`. An update names the extension it updates, as
`@puddleworks/<name>`, and a new one names none: `"change": {"kind": "new"}`.
Anything else is refused. It is optional, and a spec without it hasn't said: it
is unknown, never taken as new.

Give it when logging the request, and it starts the draft spec:

```bash
swamp behavior run capture create_request --input as=olive@example.com \
  --input title="Count stock in two rooms" --input description="…" \
  --input 'change={"kind":"update","extension":"@puddleworks/stock-counts"}'
```

Or set it in the spec with `edit_specification` or `revise_specification`. An
edit that leaves it out keeps the one already there. It is part of what is
agreed, so the spec hash covers it and changing it after agreement takes a new
version. A spec without it hashes as it did before. The exported
`outcome-spec/v1` carries it as the optional `specification.change`, the
Markdown has a "New or an update" section when it is set, and the page shows it
with the spec. It is not a hint like `candidateExtensions`, which also lists
extensions that are only reused. See
[ADR-0043](docs/adr/0043-specs-say-new-or-update.md).

## Add-ons in detail

Each of these is optional. A Capture without them works as the tracker described
at the top.

### Hand an agreed spec to a factory

Once a request is Agreed, a builder takes the agreed spec to whichever factory
they use, and brings the result back. Any factory that reads
[`outcome-spec/v1`](https://github.com/puddle-works/puddleworks-factory/blob/main/docs/contracts/outcome-spec.md)
and writes
[`build-result/v2`](https://github.com/puddle-works/puddleworks-factory/blob/main/docs/contracts/build-result-v2.md)
works; the factory's own README says how to run it. In order:

1. Join the request as a builder, if you haven't yet:

   ```bash
   swamp behavior run capture join_request --input id=12 --input as=bea@example.com
   ```

2. Write the agreed outcome spec to a file the factory can read. `out` is a path
   relative to the repository, or a full path; a path that climbs out of the
   repository with `..` is refused. A full path can be anywhere you can write,
   as [ADR-0031](docs/adr/0031-two-trusts-capture-keeps.md) records. Its folder
   must already exist, and a file already there is replaced.

   ```bash
   swamp behavior run capture export_outcome_spec --input id=12 \
     --input as=bea@example.com --input out=stock-counts.outcome-spec.json
   ```

   The file's `agreement.specHash` is the agreed version's hash. The factory
   checks it against the spec and refuses a file where they differ, so hand it
   the file as written.

3. Mark the request Building as you start:

   ```bash
   swamp behavior run capture start_building --input id=12 --input as=bea@example.com
   ```

4. Build with the factory, giving it the file from step 2. It writes a build
   result file.

5. Record the result, with the full path of the file the factory wrote (see
   [Record what was built](#record-what-was-built)):

   ```bash
   swamp behavior run capture record_build_result --input as=bea@example.com \
     --input result=/full/path/to/stock-counts.build-result.json
   ```

The same steps written for a new team using Capture with a factory are tracked
in
[agent-exchange#13](https://github.com/puddle-works/agent-exchange/issues/13).

### Record what was built

Agreed means ready to build. A factory builds from the outcome spec and writes a
[`build-result/v2`](https://github.com/puddle-works/puddleworks-factory/blob/main/docs/contracts/build-result.md)
file (v1 is still read). `record_build_result` records it against the request
its `source.url` names (`<appUrl>/requests/<id>`, the page the outcome spec
gave), so it takes no `id`:

```bash
swamp behavior run capture record_build_result --input as=bea@example.com \
  --input result=builds/stock-counts.build-result.json
```

`result` is a file path, relative to the repository or in full, an https URL,
JSON text or, from a workflow, an object. The outcome owner or a builder may
record one. Its `source.version` and `source.specHash` must be the agreed
version's, so a build of something else is refused. Each build needs a published
version label of its own, trimmed of spaces: a label already used on the
request, such as one a router test or acceptance test tried, is refused unless
it is the same build again, perhaps built later. So a revised spec's build can't
borrow the label the version before was tested under.

A build result recorded without `examples`, the builder's report of each agreed
phrase, can be recorded again under its own label with them added. Everything
else must be exactly as recorded, `builtAt` included, and each example already
reported must stay as it was: the new result may only add phrases it didn't
report. Capture keeps both records, the request's history says "Examples added
to the build of" its label, and release is worked out again on the router tests
already stored for that label, so no new test is needed. Any other change under
a used label is still refused.
[ADR-0041](docs/adr/0041-a-build-can-gain-examples-under-its-label.md) says why
this keeps the rule above.

An https URL gets 30 seconds to answer in full, and at most 1 MB. Capture
follows up to 5 redirects itself and refuses one that leaves https before asking
anything of it. An answer that isn't JSON is refused without quoting it. The
same goes for the outcome spec `revise_specification` takes.

Capture finds the request from the last `/requests/<id>` in `source.url`,
whatever comes before it. So a result is still recorded after `appUrl` changes,
say from the local viewer to a served address, and when a factory writes the
host in lower case or leaves out the default port. A result for a request id
that isn't here is refused in the same words as one you can't see.

Once a build is published, the outcome owner installs that version on their
machine, sends each agreed phrase through puddlerouter, and records what came
back:

```bash
swamp behavior run capture record_router_test --input as=olive@example.com \
  --input id=1 --input version=2026.10.23.1 \
  --input 'results=[{"phrase":"what should I order this week","outcome":"answered"}]'
```

Each `outcome` is `answered`, `answered-after-yes` (a write recipe asked for a
yes, then ran) or `not-answered` (it went to Claude, or no recipe answered),
with an optional `note`. Only the outcome owner can record one, and only for the
current build's published version. A request a bot logged with no requester is
handed to the person who asked first, with `transfer_ownership`. Each test
replaces the last for that version.

| Status   | When                                                                                                                                                                                                                                                           |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Building | Work is started, the first result is recorded, or the latest isn't released                                                                                                                                                                                    |
| Released | The latest build is published, its published recipe or recipes match the agreed recipe, and the outcome owner's router test of that version answered every phrase. For an app spec: the outcome owner's acceptance test of that version passed every criterion |

When work starts, before there is any result, a builder on the request, or its
outcome owner when the people list marks them a builder, can mark it Building:

```bash
swamp behavior run capture start_building --input as=bea@example.com --input id=1
```

It works only while the request is Agreed, and only when the agreed spec has
something to release it on: recipe examples for a recipe spec, so one agreed
before recipes is refused until a revision adds one, or acceptance criteria for
an app spec. An outcome owner who isn't a builder can't do it. Results recorded
after that keep it Building until one is released. A factory that never calls it
is unaffected: its first result moves the request to Building.

The latest build is the one built last (`builtAt`), whatever order the results
come in. A recipe spec's is released when:

- its `examples: [{ phrase, passed, detail? }]`, the builder's own check, pass
  every example in the agreed recipe, the requested phrase among them. A phrase
  the result leaves out counts as not passed, and a spec agreed before recipes
  has no examples, so it is revised first;
- it is published, and its `recipe: { id, phrases, empty }`, copied from the
  recipe as published, has every agreed phrase exactly as written, and `empty`
  is the agreed `whenEmpty` word for word: the same characters, with no change
  of case, spacing or punctuation. A build that published several recipes lists
  them in `recipes` (2 to 20, each with its own `id`) in place of `recipe`:
  every agreed phrase must be in some recipe's `phrases`, and every recipe's
  `empty` must be the agreed `whenEmpty`, word for word. A spec with a blank
  `whenEmpty` can't be released until it says what the answer is when there is
  nothing to show;
- the outcome owner's latest router test of the published version answered every
  agreed phrase.

Either method can release the request: the result, when a test of its version is
already there, or the test. A newer build that publishes another version needs a
new test, and a failing retest takes a Released request back to Building. A
build-result/v1 has no `recipe`, so it can't release a request; its `recipeId`
and `router`, which the builder reported, are shown on the page as that.

"Before it is released" on the page lists what is missing, and while a published
build isn't released, `record_build_result`'s log says why. Recording the same
result again changes nothing.

From Building or Released the request can be revised, as from Agreed; once the
new version is agreed, it waits for a build of that. A Building request can be
withdrawn; a Released one can't. The page shows the latest build: the
repository, branch and pull request, the published version and its registry page
(`https://swamp-club.com/extensions/<extension>`), and how each example came
out. See [ADR-004](docs/adr/ADR-004-build-results.md) and
[ADR-005](docs/adr/ADR-005-start-building.md).

### Every recipe spec has a recipe

A recipe spec describes phrases puddlerouter answers without calling a model. It
is `kind: recipe`, the kind a spec has when it says none, and the kind every new
request starts with unless `newSpecKind` is `app`. Without puddlerouter, use app
specs; see [A general spec](#a-general-spec-not-a-recipe).

A recipe spec's recipe says what must answer it: the phrases someone will ask
(`examples`, each with what the answer shows), what to answer when there is
nothing to show (`whenEmpty`), any pieces taken from the phrase (`pieces`, each
an `int`, `repo` or `word`), and extensions to start from
(`candidateExtensions`). It says what, not how. A spec can't be proposed until
its recipe has at least one example and every example has an answer.

`candidateExtensions` is the only place a spec names an extension, package or
library to build on, and it is a hint for the builder's reuse check, not a
requirement. The one other extension a spec can name is the published one it
updates, in `change` (see
[New extension, or an update to one](#new-extension-or-an-update-to-one)). The
problem, outcome, scope, constraints and acceptance criteria don't name one, and
nothing else names what will be built: those are the builder's calls. When a
request says "should build on @x/y", the draft keeps the need behind it and
lists `@x/y` as an extension to start from. Only something the requester truly
must have, such as a platform rule, goes in `constraints`, with the reason:
"Must use @x/y because the platform team only supports it". The builder stand-in
drafts this way, and the spec review flags anything else (see
[ADR-0029](docs/adr/0029-specs-name-no-way-to-build.md)).

`whenEmpty` is the words the recipe shows, written exactly as they will appear:
"Nothing needs ordering.", not "Says nothing needs ordering." It is compared
word for word with what the published recipe shows (see the release rules under
Record what was built), so a description of the answer can never be released.
The spec form says so, the stand-ins are told so, and the spec review is asked
to flag a `whenEmpty` that describes the answer. When one starts like a
description ("Says…", "Shows…") or says "saying", Capture points that out to the
reviewer.

A request raised with the phrase it was asked as (`create_request`'s `phrase`)
keeps it as `requestedPhrase`. Its draft spec starts with that phrase as the
recipe's first example and an `R1` acceptance criterion naming it. The phrase is
the requirement: an edit that rewords it or moves it from first is refused, and
the spec can't be proposed while no criterion names it. Other phrasings can be
added after it. An `edit_specification` that leaves the recipe out keeps the one
already there. The exported `outcome-spec/v1` carries the recipe and the
requested phrase as optional fields, and the Markdown has a Recipe section.

```bash
swamp behavior run capture create_request --input title="Weekly stock counts" \
  --input description="We copy counts from paper every Friday." \
  --input phrase="what needs counting this week" \
  --input candidateExtensions='["@example/stock"]'
```

The same `idempotencyKey` from the same person always gives back the same
request. Reads (`get_request`, `list_requests`, `count_requests`) write what
they found as `view`, `requestList` and `requestCount` data; `agree` writes
`outcomeSpec`, and `export_outcome_spec` writes it again, or
`outcomeSpecMarkdown`, recording the export without moving the request on. A
request an older Capture saved as Exported reads as Agreed.

Programs now have a versioned read contract:
[a request list](docs/contracts/capture-request-list-v1.md) and
[one request](docs/contracts/capture-request-v1.md), each with a JSON Schema and
example. Both keep the existing output fields and add a `format` marker; each
request includes `number`, `title`, `status`, `updatedAt`, `agreedVersion` and
`agreedAt` (the agreement fields are `null` before agreement). Read these method
outputs rather than Capture's stored `request` resources. For example, using
your behavior's name and an account in its people list:

```bash
swamp behavior run capture list_requests --input as=olive@example.com \
  --input changedSince=2026-12-16T09:00:00Z --json
swamp behavior run capture get_request --input as=olive@example.com --input id=12 --json
```

`changedSince` excludes requests updated at or before the given time, before
applying `max`. Leave it out to list as before. Read the returned
`dataArtifacts[].attributes`; a result with `truncated: true` is incomplete, so
don't advance a polling checkpoint. The list contract explains polling limits
and how an existing reader upgrades. The contract files also ship in the
extension's additional files.

Each step logs the request's status and its revision, which counts every change
to the request. While a spec is up for agreement, the line also names that
spec's version, which is the version `agree` takes:

```text
Proposed request #12 (…): now ready_for_agreement, revision 4; spec version 1 is up for agreement
```

```bash
swamp behavior run capture agree --input as=olive@example.com --input id=12 --input version=1
```

### Ask puddlerouter what's in Capture

Capture ships its own puddlerouter recipe, so asking "last 5 things in capture"
gets an answer from Capture without calling a model:

```text
Last 2 in Capture:
#80 Recipe wanted: last 5 things in capture (building)
#79 Weekly stock counts (draft)
```

It lists the requests you are on, most recently changed first, up to the number
you asked for (1 to 99). puddlerouter shows the first 20 and says how many more
there are. With none, it answers "Nothing in Capture yet." Phrasings like "show
me the last 3 requests in capture" or "latest 10 items in capture?" work too.

The recipe is `@puddleworks/capture-latest-requests`, a workflow whose one step
runs `list_requests`. The extension is labelled `puddlerouter-recipe`, so
`@puddleworks/recipes-sync` finds it as a recipe pack. That has a cost: sync
pulls every labelled pack its allowlist covers, and `@puddleworks/*` is on it by
default. So each sync installs Capture in a repository that doesn't have it, and
updates it to the latest release in one that does. `allow:` can't remove that
scope, so the only way to stop it is not to run sync. You need:

- `@puddleworks/recipes` at 2026.11.27.1 or later, the first release that fills
  the recipe's `as` from the `requester` in the repository's
  `puddlerouter.yaml`. An older one drops this recipe at sync. The requester
  comes only from that file, never from what was asked. Without it, nothing
  runs, and the answer says to set it.
- A `@puddleworks/capture/requests` behavior named `capture`, with the requester
  on its people list (`add_person`). Otherwise every ask fails, and puddlerouter
  only says swamp exited 1.
- Capture has write methods, so it isn't labelled `effects-read`. To answer
  without asking first, list the method under `reads` in `puddlerouter.yaml`:

```yaml
requester: you@example.com
reads:
  - "@puddleworks/capture/requests list_requests"
```

#### The latest requests in one status

Three more recipes answer for one status at a time, so "show me the latest 5
requests in Agreed in capture" gets:

```text
Latest 2 Agreed in Capture:
#14 Weekly stock counts (updated 2026-11-12T16:57:21.275Z)
#9 Holiday rota (updated 2026-11-10T08:20:37.246Z)
```

They list the requests you are on in that status, most recently updated first,
up to the number you asked for (1 to 20), each with its number, title and when
it was last updated, as Capture stores it (UTC). With none, the answer is "No
requests are in that status." The statuses are Draft, Discussing and Agreed, in
any case ("in agreed in capture" works too), and phrasings like "list the last 3
requests in Discussing in capture" or "latest 10 items in draft in capture?"
work as well. Any other status, such as Building, matches none of them, so the
turn goes to the model as usual.

They are `@puddleworks/capture-latest-draft-requests`,
`@puddleworks/capture-latest-discussing-requests` and
`@puddleworks/capture-latest-agreed-requests`. Each runs `list_requests` with
its status fixed: `list_requests` takes only its lower-case status values, and a
recipe passes what it captures unchanged, so the status can't be a captured
word. They need what the recipe above needs: the requester in
`puddlerouter.yaml`, a `capture` behavior, and `list_requests` under `reads` to
answer without asking first. Like it, they only read: `list_requests` rewrites
nothing but its own stored list (`requests-mine-<status>`). Each recipe answers
from its own `list_requests` run, without `changedSince`, so a filtered run
never changes its answer. A `list_requests` run with `changedSince` does save
its list under that same stored name, so anything that reads the stored list
afterwards gets the filtered one. A later version will name filtered lists
apart.

#### How many requests are in a stage

Ten more recipes count, so "how many requests are in draft" gets:

```text
Draft in Capture: 12
```

and "how many requests are in each stage" gets every stage, with 0 for one with
none:

```text
Requests in Capture by stage:
Draft: 12
Discussing: 3
Ready for agreement: 0
Agreed: 2
Building: 4
Released: 9
Withdrawn: 1
Declined: 0
Duplicate: 5
```

They count the requests you are on, the ones "last 5 things in capture" lists,
exactly: there is no limit, so a stage with more than `list_requests`' 500 or
1000 still gives its whole number. A stage with none answers "No requests are in
that stage." The answer shows stage names and numbers only. Counting changes no
request.

Any of the nine stages works: Draft, Discussing, Ready for agreement, Agreed,
Building, Released, Withdrawn, Declined and Duplicate, in any case, with or
without "requests", "in" before the stage, "in capture" after it and a question
mark: "how many are in draft?", "How many requests are in Draft in Capture?" and
"how many requests are withdrawn" all work. Any other stage, such as "how many
requests are in limbo", matches none of them, so the turn goes to the model as
usual.

They are `@puddleworks/capture-count-draft-requests`,
`@puddleworks/capture-count-discussing-requests`,
`@puddleworks/capture-count-ready-for-agreement-requests`,
`@puddleworks/capture-count-agreed-requests`,
`@puddleworks/capture-count-building-requests`,
`@puddleworks/capture-count-released-requests`,
`@puddleworks/capture-count-withdrawn-requests`,
`@puddleworks/capture-count-declined-requests`,
`@puddleworks/capture-count-duplicate-requests` and
`@puddleworks/capture-count-requests-by-stage`. Each runs `count_requests`, with
the stage fixed in its step for the nine: a recipe passes what it captures
unchanged, and can't capture "ready for agreement" at all, so the stage can't be
a captured word. `count_requests` writes nothing but its own stored count
(`request-count-<stage>`, or `request-count-all`). They need what the recipes
above need: the requester in `puddlerouter.yaml` and a `capture` behavior. To
answer without asking first, add `count_requests` under `reads`:

```yaml
reads:
  - "@puddleworks/capture/requests list_requests"
  - "@puddleworks/capture/requests count_requests"
```

### Capture asks Search about every new request

Before anyone builds anything, it is worth knowing whether something already
does the job. So every new request, however it arrives (a person's
`create_request`, the router's log step, a `capture:` turn or Dredge intake), is
passed to **Search** (`@puddleworks/search`), a separate swamp extension. Search
looks in your organisation's own collectives first and then the whole swamp
registry. No model picks or ranks anything. Capture asks it with the phrase the
request was asked as, or its title when there is none, and keeps what comes
back:

- up to three extensions, added to the draft spec's `candidateExtensions` after
  any the caller gave;
- for each one, its version, whether it is your organisation's, and what may
  stop your team adopting it, such as no licence, no review or a low score;
- which way the request seems to lean:

| Hint   | When                                                  | Factory `assess` verdicts it could become                                                         |
| ------ | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Reuse  | an extension found already ships puddlerouter recipes | `done`                                                                                            |
| Smoosh | extensions were found that may do most of it          | `recipe-in-our-extension`, `workflow-in-our-extension` (ours) or `recipe-in-pack`, `workflow-app` |
| Create | nothing usable matched                                | `build-functionality`                                                                             |

Deprecated or withdrawn extensions are listed with that barrier but never
suggested. The hint is for the builder, not a decision: the Factory's reuse
check decides, once the builder has checked each candidate fits.

The request page shows all this under "In the registry". `get_request` returns
it as `registrySearch`, in Search's `puddleworks.dev/search-result/v1` shape,
and `create_request` logs the hint. A retry that gives back the same request
doesn't ask again. Requests logged before this change keep the search they had
and show it as before.

Capture runs Search as its own swamp run, in the repository Capture runs in
(`swamp behavior run search find --input '{…}' --json`), and waits at most 20
seconds. Whatever happens, the request is logged. If Search fails, takes too
long or answers in another format, the request is logged without candidates: it
records `registrySearch` with `ok: false`, and the page says Search couldn't be
asked. If the repository has no Search behavior at all, swamp says so (its
`model_not_found` error), and Capture records `registrySearch` with `ok: false`
and `setUp: false`. The page then shows no "In the registry" section, because
there is nothing to report until Search is set up, and `create_request` logs
"Search isn't set up: there is no search behavior here, so it wasn't asked. Set
searchRegistry to false to stop asking."

`@puddleworks/search` isn't in the swamp registry yet. Until a behavior named
`search` (or the name in the `search` setting) exists in the repository, every
new request records `registrySearch` with `setUp: false` and its page leaves the
registry out. To stop asking, set `searchRegistry` to `false`:

```bash
swamp behavior edit capture # set searchRegistry: false
```

Once Search is published, install it beside Capture:

```bash
swamp extension pull @puddleworks/search
swamp behavior create @puddleworks/search search
```

Capture's settings:

| Setting          | Default                                          |
| ---------------- | ------------------------------------------------ |
| `searchRegistry` | `true`; `false` means Search isn't asked         |
| `search`         | `search`: the name of the Search behavior to ask |

Which collectives are searched, and the label, content type and licence filters,
are Search's own settings, so every caller gets the same answer. See Search's
README, and [ADR-0025](docs/adr/0025-capture-asks-search.md), which replaces
[ADR-0022](docs/adr/0022-search-every-request.md).

A request the logging account already owns can be handed to the person who
asked. Only the outcome owner can do it, so act as the logging account:

```bash
swamp behavior run capture transfer_ownership --input as=intake-bot@example.com \
  --input id=12 --input to=olive@example.com
```

The new owner takes over every outcome owner's step, the old one stays on as an
observer, and the history records the change. It works while the request is a
draft or open.

It replaces `@puddleworks/capture-client`, which called the Node app's API.

A tool often logs the same need more than once, and each time it is a new draft.
Close a repeat with `close_as_duplicate`, naming the request it repeats with
`of`. The outcome owner or any builder can, while the repeat is a draft or still
open, and the request it repeats must not be closed. The repeat moves to
Duplicate, and the page shows the other request as "asked N times", linked to
each repeat:

```bash
swamp behavior run capture close_as_duplicate --input id=14 --input of=9 \
  --input as=bea@example.com
```

### Discuss requests in Slack

`@puddleworks/capture/slack` runs a Slack app (Socket Mode, so it needs no
public URL) that gives each request one thread in a channel. It calls Capture's
methods itself, one `swamp behavior run` each, so Capture's rules decide every
step.

- `/capture` raises a request as a draft; Submit starts its thread.
  `/capture
  12` shows your steps on #12.
- A reply in a request's thread is posted on the request as you.
- Buttons are shown only to you, and only for steps Capture would let you take
  now: Submit, Propose, Agree, Ask for changes and Withdraw for the outcome
  owner, and Record router test or Record acceptance test once a build is
  published; Join, Edit spec, Start building and Record build for builders; Mark
  answered for open questions. Any other step Capture would let you take is
  named under them, to take with `swamp behavior run`. Slack and the Capture app
  take their buttons from one list of steps, so a step Capture gains can't be
  left out of either.
- Agreed, Building, Released and a failed router test are posted into the
  thread.
- Each Slack user is matched by their Slack email to the people list, and every
  method runs with that person as `as`. Anyone not on the list is refused, and
  nothing in a Slack payload can change who acts.

Create the Slack app from
[`docs/slack/capture-app-manifest.yaml`](docs/slack/capture-app-manifest.yaml),
put its tokens in a vault, and set the behavior up with vault expressions:

```bash
swamp vault create local_encryption capture-slack
swamp vault put capture-slack bot-token   # prompts; paste the xoxb- token
swamp vault put capture-slack app-token   # prompts; paste the xapp- token
swamp behavior create @puddleworks/capture/slack slack \
  --global-arg channel=C0123ABCD \
  --global-arg 'botToken=${{ vault.get("capture-slack", "bot-token") }}' \
  --global-arg 'appToken=${{ vault.get("capture-slack", "app-token") }}'
swamp behavior run slack serve   # until stopped; run it as a service
```

Everyone in the channel reads every submitted request and its discussion, so
make it a private channel holding only Capture's builders and the people who
raise requests. Capture's sharing rules (a builder may read any submitted
request) still decide every step, but Slack shows the channel to all its
members.

Each thread's place is kept as `thread-<requestId>` data, so a restart picks up
where it left off.

`serve` runs one process for each Capture step and each stand-in turn:
`swamp behavior run <requests> <method> --input <JSON> --literal-inputs --json`,
or `swamp workflow run @puddleworks/capture-stand-in`, in the repository. The
method names are fixed in the app, the input is one JSON argument read as data
(never evaluated), and no shell is involved. `swampPath` names the swamp command
if it isn't on `PATH`.

### Stand-in agents

When one person is both a request's outcome owner and its builder, a stand-in
agent takes the role they aren't playing, so the request is still discussed by
two sides. Each agent is its own entry in the people list, so the history shows
what it said:

```bash
swamp behavior run capture add_person --input email=builder-agent@example.com \
  --input name="Builder agent" --input standIn=builder
swamp behavior run capture add_person --input email=requester-agent@example.com \
  --input name="Requester agent" --input standIn=requester
```

Which role the person plays is one rule, `personPlays` in
`extensions/models/_lib/domain/stand_in.ts`: before the spec is agreed (draft,
discussing, ready for agreement) they are the requester and the builder agent
joins; from Agreed on they are the builder and the requester agent joins. A
revision of an agreed spec counts as the builder's, so while it waits for
agreement the requester agent challenges it; accepting it is still the person's.
When the requester and the builder are different people, neither agent joins.

The builder agent asks about the current process, drafts the recipe and the
reads-or-writes section, proposes the spec and raises revisions. The requester
agent answers from the request as written, challenges the recipe and `effects`,
and flags drift from what was asked. Capture enforces in code that a stand-in
only talks, drafts and proposes: it can't agree, ask for changes, resolve a
question, post a decision, record a build or a router test, withdraw, close a
duplicate, own a request or be invited, and every method other than
`stand_in_prompt` and `record_stand_in_turn` refuses it.

`@puddleworks/capture-stand-in` runs one turn with an agent behavior such as
`@mgreten/cli-agent`, as `capture-review-spec` does. The Slack app runs it when
the person replies, submits, edits the spec, asks for changes or resolves a
question, and when a revision or a failed router test arrives. The Capture app
runs it after the same steps, once `standInAgent` is set on the requests
behavior: `@puddleworks/capture-app-step` asks `app_stand_in` whether a turn
follows and, if one does, runs the stand-in workflow nested, with the stand-in
for that role. As in Slack, the stand-in is the one named by `builderAgentAs` or
`requesterAgentAs` on the requests behavior; with none named for a role, or one
who isn't a stand-in for it, no turn follows. The app shows the step as done at
once; the agent's messages appear when its turn ends. The person needs no grant
beyond `run` on `@puddleworks/capture-app-step`, and whatever the agent behavior
itself reads, such as a vault, since a run's vault use is checked against who
started it.

Each turn has its own time limit, so a slow agent can't hold a request for ever,
and nothing has to cap every run on serve. The requests behavior's
`standInTurnMinutes` sets it: 25 minutes unless you change it, and at most 55.
The stand-in workflow passes it to the agent as `wallTimeoutMs`, and the agent
is stopped when it is reached. A turn run by hand or from Slack gets 25 minutes;
pass `--input turnTimeoutMs=…` (in milliseconds) to change it.

When the agent behavior has its own `wallTimeoutMs` setting, **the lower of the
two wins**. An agent set to 10 minutes stops a 25-minute turn at 10 minutes, and
an agent set to 60 minutes (`@mgreten/cli-agent`'s default) still stops at 25.
An agent with no such setting, such as Herdr's agent-exchange agent, gets
Capture's limit. Both `@mgreten/cli-agent` and the agent-exchange agent stop the
agent at the limit they are given.

As in Slack, one turn the app brings in runs on a request at a time: a step
taken while one is running brings in none. The turn holds the request in
`stand-in-lock-<id>` and frees it when it ends, whether or not it succeeded. A
run that never finishes, such as one serve stopped, holds it until the claim
lapses: the turn's own time limit plus 5 minutes, so the agent has been stopped
before another turn can start, as long as it honours `wallTimeoutMs`. Swamp
doesn't stop a run at the workflows' `maxWallClock` tag, and the app can't give
a run a deadline, so nothing else ends a turn. The lock is the app's own: it
doesn't hold back the Slack app's turns, or a `@puddleworks/capture-stand-in`
run started by hand.

A revision or a failed router test recorded elsewhere, such as from Slack or the
command line, also brings in a turn, as in Slack. Capture notes how far it has
followed each request in `stand-in-seen-<id>`: its status and how many router
tests it has. It notes a request the first time someone takes a step on it in
the app while `standInAgent` is set, and what happened before that brings in
nothing. When one of your own one-person requests moves on from what Capture
noted, your Capture app runs the step workflow's `catchUp` step, which takes no
step itself; Capture brings in the requester agent for a new router test that
didn't answer every phrase, or for a revision waiting for agreement. Only the
request's owner can run its catch-up: Capture refuses anyone else who runs that
step, even someone who can see the request. Capture counts the change as seen
only once the stand-in's turn is recorded on the request. A turn that fails,
such as one that waited too long for an agent busy with another request's turn,
leaves the change unseen, so the next look brings the stand-in in again. The app
tries each change once while it stays open, so it tries a failed turn again when
the request changes again or you next open the app. The app has to be open for
this: Slack polls on its own, while the app runs only as the person viewing it,
so it catches up when you next open it.

Capture removes a request's `stand-in-seen-<id>` when the request is withdrawn,
declined or closed as a duplicate, since no stand-in joins it again. While
`standInAgent` is blank, the app's next look at a request removes its record
too, and brings in no one. So when you turn stand-ins back on, they start fresh:
the first look only notes where each request is, and nothing that happened while
they were off brings in a turn. Records of requests that closed before this was
added stay, but nothing reads them.

```bash
swamp extension pull @mgreten/cli-agent
swamp behavior create @mgreten/cli-agent stand-in-agent \
  --global-arg defaultProvider=claude --global-arg defaultModel=sonnet
swamp behavior edit slack   # set agent: stand-in-agent, builderAgentAs, requesterAgentAs
swamp behavior edit capture # for the Capture app, set standInAgent, builderAgentAs, requesterAgentAs
                            # and, if 25 minutes is wrong, standInTurnMinutes
swamp workflow run @puddleworks/capture-stand-in --input id=12 \
  --input agent=stand-in-agent --input standInAs=builder-agent@example.com
```

### Have an agent review the spec

Once a specification is proposed it is frozen for agreement. An agent that never
saw the discussion makes a good second reader: it reads only the frozen spec and
says what is missing, vague or can't be checked. The
`@puddleworks/capture-review-spec` workflow runs one and puts what it found on
the request. It is optional, and Capture doesn't depend on any agent: the
repository brings its own agent behavior (see
[What an agent behavior must do](#what-an-agent-behavior-must-do)).
`@mgreten/cli-agent` runs Claude Code, Codex, OpenCode, Gemini CLI, Amp, Grok or
pi, so each repository picks its provider. The provider's CLI must be installed
and signed in on the machine.

Set it up once:

```bash
swamp extension pull @mgreten/cli-agent
swamp behavior create @mgreten/cli-agent spec-reviewer \
  --global-arg defaultProvider=claude --global-arg defaultModel=sonnet
swamp behavior run capture add_person --input email=reviewer@example.com \
  --input name="Spec reviewer"
```

Then, for each request, invite the reviewer (the outcome owner or a builder can)
and run the workflow after the spec is proposed:

```bash
swamp behavior run capture invite --input id=12 \
  --input email=reviewer@example.com --input role=reviewer
swamp workflow run @puddleworks/capture-review-spec --input id=12 \
  --input reviewer=spec-reviewer --input reviewerAs=reviewer@example.com
```

The workflow writes the review prompt (`review_prompt`, as `review-prompt-<id>`
data), has the agent answer it with a verdict and findings in JSON, and records
them (`record_review`). The reviewer sees the extensions to start from as a hint
and flags an extension, package or library to build on named anywhere else,
unless a constraint says why it is needed. Each finding becomes a question on
the request, and the verdict a decision:

| Verdict                        | What happens                                                                      |
| ------------------------------ | --------------------------------------------------------------------------------- |
| `ready` or `minor_revision`    | Stays up for agreement; agreeing waits until the findings' questions are resolved |
| `major_revision` or `not_safe` | Sent back for changes, so the spec can be rewritten and proposed again            |

Both methods refuse unless the request is ready for agreement and `as` is a
reviewer on it, and a review of a version that is no longer up for agreement is
refused. The review criteria follow the work-item lens of
[`@atalanta/sdlc-review-lenses`](https://github.com/Atalanta/swamp-sdlc-review-lenses)
(MIT), rewritten for outcome-spec fields.

### What an agent behavior must do

The spec review and the stand-in turns (below) work with any agent behavior that
has an `invokeAndParse` method of this shape, such as `@mgreten/cli-agent` or
Herdr's `@puddleworks/agent-exchange`:

| `invokeAndParse`          | What Capture needs                                                                |
| ------------------------- | --------------------------------------------------------------------------------- |
| Takes `prompt`            | What the agent is asked                                                           |
| Takes `tags`              | Labels for the run, such as `capture-request`                                     |
| Takes `wallTimeoutMs`     | Required for stand-in turns: stop the agent after this long                       |
| Returns `parsedResponse`  | Required: the agent's answer as JSON, a review or a turn                          |
| Returns `invocationId`    | Optional, with the three below: names the run, so its tokens are recorded (`ref`) |
| Returns `model`, `tokens` | Optional: the model and its `{ input, output, cacheRead, cacheWrite }`            |
| Returns `invokedAt`       | Optional: when the run began                                                      |

An agent that returns only `parsedResponse` works: the review or turn is
recorded, the usage step records nothing and says "The run reported no tokens",
and the run succeeds. A stand-in agent must stop at `wallTimeoutMs`, as
`@mgreten/cli-agent` and `@puddleworks/agent-exchange` do. Capture can't stop a
turn itself: it holds the request only for the turn's time limit plus 5 minutes,
so an agent that ignores the limit can still be running when another turn starts
(see Stand-in agents). The review doesn't need it.

### Log requests from a program

`workflows/workflow-capture-log-request.yaml` is the workflow puddlerouter runs.
It needs a `capture` behavior with `defaultAs` set to the account that logs
requests, and uses `sourceRef` as the idempotency key:

```bash
swamp workflow run @puddleworks/capture-log-request --input title="…" \
  --input description="…" --input currentProcess="…" --input sourceRef=turn-3f9a \
  --input requester=olive@example.com \
  --input phrase="what needs counting this week" \
  --input candidateExtensions='["@example/stock"]'
```

`requester` is the email of the person who asked, who must be in the people
list. They are the outcome owner, so they submit, agree and export as
themselves, and the request records that the logging account logged it from that
`sourceRef` (the page shows it in the history). The logging account isn't a
participant. A requester who isn't in the people list is refused, and nothing is
logged. Without `requester` the logging account owns the request, as before. The
same `sourceRef` from the same logging account still gives back the same
request, whoever it was logged for.

`phrase` and `candidateExtensions` are optional; given, they start the draft
spec's recipe.

#### Check first, and add the requester instead of a repeat

A tool that finds people asking for things, such as Harvester, should ask
Capture first whether the need is already there. If it is, it adds whoever asked
to that request instead of logging a new draft, so one request gathers everyone
who wants it and you can see which needs have the most support.

`find_similar` lists the requests that may already ask for some text, best
first, and changes nothing. It matches the words of titles and phrases by the
same rule the stand-in agents use to spot repeats: at least two words in common,
and half of the shorter title's. Every status counts, because a withdrawn or
declined request is an answer too, and a duplicate counts as the request it
repeats. A request logged with the same `sourceRef`, or with a requester added
from it, always matches, with score 1. It writes `similar-latest` in the
`puddleworks.dev/capture-similar/v1` shape:

```bash
swamp behavior run capture find_similar --input text="Scan git history for secrets" \
  --input sourceRef=harvester:secrets-in-history --input as=bea@example.com --json
```

Each match has its `number`, `title`, `status`, `score` (0.5 to 1) and
`askedBy`: 1 for whoever raised it, plus its added requesters and the repeats
closed into it. Closing a repeat loses nobody: the requesters added to it count
on the request it repeats, and the page names them there, each source once. A
repeat of a repeat counts on the request at the end of the chain. The output
also says when the search ran (`searchedAt`) and who searched (`searchedBy`). A
builder searches every request, drafts included, so a builder sees the number,
title, status and score of a draft they aren't on, as they may already close any
draft as a duplicate; anyone else only the ones they can read.

`add_requester` records that someone else asked for what a request asks for.
They need not be in the people list, as a tool often names a team. The outcome
owner or any builder can, on any request but a duplicate. The same `sourceRef`,
or the same email, again changes nothing, even once the request has been closed
as a duplicate, so a tool can retry safely; the run then says it already had
that requester. A request keeps at most 200 requesters. The page counts them in
"asked N times" and names them, and `get_request`'s view lists them:

```bash
swamp behavior run capture add_requester --input id=9 --input name="Payments team" \
  --input sourceRef=harvester:secrets-in-history \
  --input note="We grep for keys by hand before each release" --input as=bea@example.com
```

If a match was wrong, `remove_requester` takes the requester away again by the
`sourceRef` it was added with, so they stop counting. The same people can, on
any request:

```bash
swamp behavior run capture remove_requester --input id=9 \
  --input sourceRef=harvester:secrets-in-history --input as=bea@example.com
```

Adding or removing a requester never changes the request's status, owner or
spec.

### Quick Agree: an agent takes your steps within limits you set

When tools raise more requests than you can read, you can name an agent to take
some of your steps for you, the outcome owner: submit a draft, agree a proposed
spec, or withdraw a request. Capture checks your limits itself, so the agent
can't go past them, and every step it takes shows on the request's history as
"Quick Agree for <you>", with the rule it followed.

Name the agent with `actsFor`, then set the limits on the behavior:

```bash
swamp behavior run capture add_person --input email=quick-agree@example.com \
  --input name="Quick Agree" --input actsFor=olive@example.com
swamp behavior edit capture # set quickAgreeMaxRisk: medium
```

- `quickAgreeMaxRisk`: the highest risk of spec it may agree, `low` or `medium`.
  `off`, the default, stops it agreeing anything; it can still submit and
  withdraw. It never agrees a high-risk spec, or one that doesn't say its risk.
- `quickAgreePerWeek`: the most it may agree in any 7 days, 100 unless set.
- `quickAgreePauseAt`: it stops agreeing while this many agreed requests or more
  are waiting to be built, 50 unless set, and starts again once fewer are.
- It agrees only a version a reviewer passed (ready or minor revision) after the
  version was proposed. Its own verdict never counts, even if you invite it as a
  reviewer.

The agent takes a step with `act_for`, naming the rule it followed:

```bash
swamp behavior run capture act_for --input id=42 --input step=agree \
  --input rule="6 sessions, medium risk, review passed" --input as=quick-agree@example.com
```

To check its work, read the history: each of its steps names the agent and the
rule. To undo one, revise an agreed spec back to discussion as usual, or
`reopen` a request it withdrew or closed as a duplicate, which puts it back at
the step it was at. You or the agent can reopen, even when the agent isn't on
the request, but the agent only while it still acts for you; a request a person
closed stays closed. The agent can't see requests of people it doesn't act for:
`act_for` on one answers that there is no such request.

To stop it, set `quickAgreeMaxRisk=off`, or take its `actsFor` away with
`update_person --input actsFor=`.

### The weekly triage: a shortlist instead of the whole backlog

When tools raise more drafts than you can read, the weekly triage reads them for
you. It runs as your Quick Agree agent, so it only touches drafts you own, and
Capture checks each step it takes. Each week it:

1. **Clears drafts by rule.** It withdraws a one-off command ("Recipe wanted: cd
   …"), a draft for an extension that is already published, and a draft nobody
   has touched in 60 days that no repeat was closed into. It closes a repeat of
   another request you can read as a duplicate, which counts the repeat as one
   more person asking on the request that stays. Two titles count as a repeat
   when they score 0.8 or more on the same word match `find_similar` uses. It
   never clears a draft that someone was added as asking for; you decide those.
   One run clears at most 50 drafts (`maxClears`).
2. **Ranks the rest** by how many asked (the sessions Dredge saw it in, plus
   added requesters and repeats, counted as `find_similar` counts them), then
   Dredge's score, then oldest first.
3. **Writes you one message** (`triage-latest`): the top 20 drafts, one line
   each with the agent's suggestion, for you to answer (a) submit, (b) withdraw
   or (c) leave; then every step it took, with 5 marked "Please check", and
   apart from them any step Capture refused, with why.

It doesn't agree anything; agreeing stays with `act_for` and its limits.

Run it as the agent. With `apply` false, the default, it only plans and changes
nothing; with `apply` true it takes the steps:

```bash
swamp workflow run @puddleworks/capture-weekly-triage --input as=quick-agree@example.com
swamp workflow run @puddleworks/capture-weekly-triage --input as=quick-agree@example.com \
  --input apply=true --input 'published=["@puddleworks/branch-check"]'
```

Schedule it weekly, such as Friday morning, on the desk. Every step shows on the
request's history as Quick Agree's, with its rule. To undo one, `reopen` the
request: it goes back to a draft, and a duplicate loses its link.

On your desk's 551 requests of 18 December, it would clear 55 of the 364 drafts
(47 repeats, 5 one-off commands, 3 published extensions) and rank the other 309.
None was 60 days old yet.

### Many actions from one file

To act on a list of requests in one go, write the actions to a JSON file and run
it. Nothing else can change Capture until the run ends:

```json
{
  "actions": [
    {
      "request": 12,
      "action": "edit_specification",
      "specification": "12.json",
      "etag": "r7"
    },
    { "request": 12, "action": "propose", "etag": "r7" },
    { "request": 15, "action": "withdraw", "reason": "Already done by hand." },
    { "request": 18, "action": "close_as_duplicate", "of": 12 }
  ]
}
```

```bash
swamp workflow run @puddleworks/capture-triage --input as=bea@example.com --input batch=triage.json
```

Up to 500 actions run in order, as the person in `as`. `request` is a number or
an id. Each action is named after a Capture method, follows its rules and takes
its arguments:

| Action                              | Arguments                                                                  |
| ----------------------------------- | -------------------------------------------------------------------------- |
| `edit_specification`                | `specification`                                                            |
| `revise_specification`              | `reason`, with `outcomeSpec`, or with `specification` and `basedOnVersion` |
| `propose`, `submit`, `join_request` | none                                                                       |
| `withdraw`                          | `reason` (optional)                                                        |
| `edit_details`                      | any of `title`, `description`, `currentProcess`                            |
| `close_as_duplicate`                | `of`: the request it repeats                                               |
| `request_changes`                   | `note` (optional)                                                          |

`specification` and `outcomeSpec` are JSON files, relative to the batch file.
The file and every spec it names are checked first, and any problem refuses the
lot, listing them all.

`etag` is optional. `get_request` and `list_requests` give each request's, and
any change to the request raises it. Give the one you read, and if the request
has changed by the time the run starts, its actions are skipped. Without one, an
action is judged on the request as the run finds it.

- An action that doesn't fit the request's state is skipped; one refused for
  another reason failed. Both say why, and other requests go on.
- After a failure, an old etag or a spec that wasn't applied, the later actions
  on that request are skipped too.
- What was done stays done, unless the run itself is killed: swamp then drops
  all it wrote. Running the same file again skips a step already taken and makes
  an edit again with the same text. That is safe only while nobody else has
  changed the request, so give each action its `etag` if you may run it twice.

The run is kept in `batch-latest`: each action's outcome, and each request's
expected and actual state. With `@puddleworks/recipes`, puddlerouter answers
"show the last capture triage run" and "show failures in the last capture triage
run" from it. To have it answer without asking first, add the method under
`reads` in `puddlerouter.yaml`:

```yaml
reads:
  - "@puddleworks/capture/requests batch_latest"
```

An answer is at most 20 lines; a longer list ends with how many more. Or ask
directly:

```bash
swamp behavior run capture batch_latest --input show=failures
```

This is separate from the weekly triage above, which decides for itself which
drafts to clear.

### Model tokens spent on a request

To fit as many requests as a weekly Claude subscription allows, each request
records the model tokens spent on it, by run, and the page shows them under
"Model tokens". The list shows the last 7 days, today first: each day's tokens,
how many were cache reads, and the requests and runs they went on, with the 7
days' total. Days are counted in the page's own time zone.

Capture keeps every usage record; none expire. So that each refresh stays quick
as records pile up, the list reads only the records spent in the last 8 days,
and a request's page reads only that request's own records, so its total covers
every run. A run recorded with a `spentAt` more than 8 days ago shows on its
request's page the next time the page is opened.

Every caller reports with `record_usage`. Recording one changes nothing on the
request, not even when it was last updated. Anyone who can read the request may
record. A stand-in agent may record its own turn: on a request it is on, or one
where Capture's rule gives it a turn now. It can't record on any other request.

```bash
# An Amp thread, for the time it spent on #12
swamp behavior run capture record_usage --input id=12 --input source=amp \
  --input ref=T-…@2026-12-06T09:00:00Z --input purpose="worked in the batch thread" \
  --input ampUsage="$(amp threads usage T-… --details \
    --start 2026-12-06T09:00:00Z --end 2026-12-06T09:40:00Z)"
# Any other run, with its own counts
swamp behavior run capture record_usage --input id=12 --input source=dredge \
  --input ref=timer-0612 --input purpose="intake scoring" \
  --input 'models=[{"model":"sonnet","input":52000,"output":1800,"cacheRead":40000}]'
```

Give the tokens one way: `model` and `tokens` (a cli-agent invocation's),
`models`, or `ampUsage`. `input` counts cache reads, as Claude Code and Amp
report it, and a run's total is input, output and cache writes. `ampUsage` is
the text `amp threads usage --details` prints, read for its window, which
becomes when the run started and ended, and each model in its Models table. Amp
gives cache reads for the whole window, so they are kept only when one model
ran. Text it can't read is refused, never recorded as zero, and so is `tokens`
with none of `input`, `output`, `cacheRead` or `cacheWrite`. `spentAt` is the
day the run counts on, and defaults to the window's end, or now.

Each run is one `usage` record (`usage-<id>-<key>`) for its `source` and `ref`,
and recording the same pair again replaces it. Only whoever recorded a run can
replace it; anyone else reusing its `source` and `ref` is refused. So when one
Amp thread works through several requests, use the thread and the window's start
as `ref`, and measure each request's own window; the time between requests
counts for none.

`@puddleworks/capture-stand-in` and `@puddleworks/capture-review-spec` record
their agent's run themselves, as `cli-agent`, after it answers: its
`invocationId`, `model`, `tokens` and `invokedAt`, as `@mgreten/cli-agent`
writes them. That step is separate, so if it fails, the turn or review is still
recorded. An agent that reports no tokens, such as Herdr's or a Grok provider,
records nothing there and the run still succeeds. Usage isn't carried in a
`capture-snapshot/v1`. See [ADR-0028](docs/adr/0028-request-usage.md).

### Several machines, one list (Reservoir, partly built)

**The hub's request cache and the sender are built, but no hub is running yet.**
They have only been tested in an orb. Deploying a hub waits for the owner.

Each machine that runs Capture has its own requests, people and numbers.
Reservoir puts every machine's shared requests in one list, on a hub: a swamp
serve that shows them in the Capture app. Each machine keeps its own record and
still works alone. The hub's request list only holds a copy, so losing it loses
no request.

- **Each machine sends what changed.** Every few minutes, a sender on the
  machine reads its request list and runs the hub's `receive` workflow on the
  hub's swamp serve. It signs in with its own server token, so the machine opens
  no port. On a machine without its own swamp serve, the operating system's
  scheduler (launchd on a Mac, cron on Linux) runs the sender.
- **Drafts stay home.** A machine shares every request once it is submitted,
  never a draft.
- **The hub knows which machine sent what.** It reads the machine from the run's
  login, never from what was sent, and refuses a request sent for another
  machine. A machine may run `receive` and nothing else on the hub.
- **The list says where each request lives.** Requests keep their machine's
  number, shown as "mac-desk #12". People are matched across machines by email.
- **Everyone let into the hub sees every shared request**, as everyone who can
  open the Capture app does today. They sign in with swamp-club.
- **The request list on the hub is read only.** You act on a request on its own
  machine, as today. A later phase will let the hub queue a step for that
  machine's next send.
- **Likely repeats are flagged.** When two machines have a request that shares
  most of its title or phrase words, the hub shows both. Their owners close one
  as a duplicate, or add a requester, on their own machine.

The same hub will also run a work queue for agents, from
`@puddleworks/agent-exchange`, as a separate piece that knows nothing about
Capture. Herdr on the Mac and Amp threads, on the Mac or in an orb, claim jobs
from it, so two of them never build the same request. Capture's list on the hub
stays read only. See [ADR-0038](docs/adr/0038-reservoir-hub-cache-and-queue.md).

The hub is planned to run on the owner's `capture` Box, as a public app whose
access is swamp serve's own sign-in. A test Box showed this works on the
smallest Box size. See
[ADR-0034](docs/adr/0034-reservoir-one-list-from-many-machines.md) for the
decisions and what has been tested.

The main Capture Desk is planned to move into the same swamp serve on that Box,
so Amp threads in orbs can reach it at one `wss://` address, signed in as
`user:amp`. That login can claim work, start building and record results, but
can't agree a request. Each Amp thread sends an "alive" heartbeat between its
steps, on a 60-minute lease. Herdr on the Mac runs the hub's workflows remotely,
and the Mac's Desk keeps a read-only copy for its recipes. **Until the hub is
live, a request marked Building is the lock:** a tool that finds a request
Building leaves it alone. See
[ADR-0040](docs/adr/0040-amp-reaches-the-hub-on-the-capture-box.md). Nothing is
deployed or moved yet.

#### Run a hub and send to it

On the hub, a swamp repository with this extension installed:

```bash
swamp behavior create @puddleworks/capture/hub capture-hub
cp docs/hub/grants-hub.yaml grants/hub.yaml   # then change the logins to yours
swamp access token mint mac-desk --principal user:mac-desk --duration 30d
swamp serve --auth-mode token --admins user:you
```

Each machine's login may run only `@puddleworks/capture-hub-receive`, which
takes the machine's name from the login itself, so `user:mac-desk` can only send
mac-desk's requests. People, or Amp's login, run `@puddleworks/capture-hub-list`
to see every machine's requests.

The sender script is not part of the installed package, because swamp packages
no shell scripts. On each machine, copy `docs/hub/send.sh` from the Capture
source repository into the repository that holds its Capture, and make it
executable. Here `../puddleworks-capture` stands for your checkout of the
Capture source:

```bash
mkdir -p docs/hub
cp ../puddleworks-capture/docs/hub/send.sh docs/hub/send.sh
chmod +x docs/hub/send.sh
```

Then, in that repository, run the sender from the operating system's timer every
few minutes:

```bash
CAPTURE_HUB=wss://hub.example CAPTURE_HUB_TOKEN=~/.config/capture-hub/token \
CAPTURE_MACHINE=mac-desk CAPTURE_AS=builder@example.com \
  docs/hub/send.sh
```

`CAPTURE_AS` must be a builder in that Capture's people list: the sender reads
`list_requests` with `scope=shared`, which lists every request except drafts,
with its people, and only a builder may ask for it. The first send, and one a
day after, sends everything; the others send what changed since the last
successful send. The script's header lists its other settings.

## Develop and maintain

### Develop

```bash
deno task check && deno task lint && deno task test
# the hub sender's tests run bash with a stub swamp, so they need --allow-run
# (CI runs it, with --frozen, as its own step with no secrets and no swamp)
deno test --allow-read --allow-write --allow-run=bash tests/hub_send_test.ts
deno task build:web   # after changing web/, rebuild the bundled page
deno fmt --check
swamp extension fmt manifest.yaml --check
```

`extensions/models/_lib/web/page/` is the page: Preact components, written with
`h()` in `.ts`, that the server renders to HTML
([ADR-006](docs/adr/ADR-006-preact-on-the-server.md)). `web/src/` holds its
shell, styles, icon and a small script (opening "Show all", and reading the page
again when the data changes), built by `web/build.ts` into
`extensions/models/_lib/web/assets.ts`. A test fails while that file is older
than its source. The domain rules are in `extensions/models/_lib/domain/`, pure
TypeScript with no I/O.

The Capture app builds the same page components for the browser; its `src/`
reads swamp data through the dashboard and renders `page/view.ts` with Preact.
It is type-checked and tested with Deno, like the rest of the repository. Bun is
needed only to build it, because `swamp app build` runs Vite with Bun and the
publish audit reads the app's `bun.lock`
([ADR-0032](docs/adr/0032-app-checks-with-deno.md)). Build it before pushing;
push refuses an app with no build:

```bash
(cd extensions/apps/capture && bun install --ignore-scripts && swamp app build)  # writes dist/ and .swamp-platform/, which git ignores
deno check extensions/apps/capture/src/  # typecheck, the shared page code included
```

Build first: the type check reads swamp's app SDK, which `swamp app build`
writes into `.swamp-platform/`. The app's tests are in `tests/app_test.ts` and
run with the rest under `deno test`. Until the app is built, the check of the
built app shows as ignored; once `dist/` is there, a missing or unreadable
`dist/assets` fails it. `tests/built_app_test.ts` checks that rule in temporary
folders, so `tests/app_test.ts` itself needs only read access.

CI does all of this on every pull request, in its `swamp` job. swamp needs a
swamp-club account in CI, so the job runs only when the repository has the
secrets `SWAMP_API_KEY` and `SWAMP_SIGNIN_TOKEN`, and only the steps that run
swamp get them. GitHub's token goes only to the step that installs swamp. The
app's packages are installed with `--ignore-scripts`, so no package's own
install script runs. Without the swamp secrets, as on a fork's pull request, it
passes with a warning that nothing was checked. It installs the swamp version
`.swamp.yaml` names from swamp's GitHub release, checked against that release's
checksums (`.github/scripts/install-swamp.sh`, which works on your machine too).
Then it builds and typechecks the app, runs the app tests against the real
build, checks every workflow against the requests behavior's methods
(`swamp workflow validate`, with a behavior named `capture` made for it), and
runs the publish dry run (`.github/scripts/publish-dry-run.sh`). The dry run
fails on anything that would stop a publish except a version already published,
as the version changes only in a release. It prints the content hash, each
registry check and each warning not yet accepted, without failing on the
warnings; they are accepted when publishing.

To try the extension from this checkout without publishing, in another swamp
repository: `swamp extension source add <path to this checkout>`.

### Move Capture to another repository

Capture's record is swamp data in one repository. To move it, export a
`capture-snapshot/v1` file there and import it in the new repository, where
`capture` is set up as above. The file holds everything: the people list with
their emails, and every request whatever its sharing, with its number, messages,
specification versions, history and idempotency keys. It is written readable by
you only and never over an existing file. Keep it out of git and delete it once
the move is checked.

Each person's swamp serve login goes with them (`loginsCarried` in
`import-latest`). A login means someone only to the serve that signed them in,
so check them when the new repository is served with another sign-in. A login
someone in the new repository already has stays theirs: the person brought in
comes without it, counted as `loginsDropped`, and can be given another with
`update_person`. Someone already in the new repository keeps their own login.

```bash
# In the old repository
swamp behavior run capture export_snapshot --input path=capture-snapshot.json
# In the new one
swamp behavior run capture import --input path=/full/path/to/capture-snapshot.json
```

Each request keeps its number unless the new repository already has a request
with it; then it gets the next free one. Check `import-latest`: on an empty
repository `requestsNumbered` is 0 and `requestsAdded` equals `requests` in the
old repository's `export-latest`. A program that logs with the same `sourceRef`
afterwards gets back the same request, as long as it acts as the same person.

### Bring in data from the Node app

The retired Node app exported everything it held (people without passwords, and
requests with their idempotency keys and history) as one `capture-snapshot/v1`
file, with no request numbers. `import` brings such a file in, as many times as
needed: what is already there is skipped, and what is new is numbered after the
requests already here.

```bash
swamp behavior run capture import --input path=capture-snapshot.json
```
