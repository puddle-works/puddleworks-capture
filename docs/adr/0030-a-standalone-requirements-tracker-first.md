# ADR-0030: Capture is presented first as a standalone requirements tracker

## Status

Accepted (2026-12-11). The owner asked, through his portfolio manager, for
Capture to be released to customers purely as a standalone requirements tracker,
with no Factory, puddlerouter, Search or Herdr, and for the README and manifest
to present it that way, with the rest as optional add-ons. On 12 Dec 2026 the
owner chose how a request finishes without a factory (CT1 (a), #132) and how a
general spec is shown (CT2 (a), #131).

## Context

`@puddleworks/capture` is public and MIT on the swamp registry. Its README and
manifest grew with the Puddleworks loop, so they opened with recipes, router
tests, puddlerouter and Factory build results, and reached app specs halfway
down. [ADR-0027](0027-one-capture-teams-grow-into.md) CX5 already decided to
describe Capture in the order a team grows into it (#91).

A test on 11 Dec 2026 of a new Capture with none of the add-ons found four
things a customer would trip over first:

1. Every request starts as a recipe spec, which can't be proposed without
   puddlerouter example phrases (#131).
2. With no Search behavior, every request said Search couldn't be asked (#125,
   fixed on main by #88 and #125: the page says nothing and the log says Search
   isn't set up).
3. A request reaches Released only through a build result and a router or
   acceptance test, so a tracker with no factory has no way to finish one
   (#132).
4. One person holding every role needed stand-in agents and a separate reviewer
   set up by hand, and the errors didn't say how (#126, fixed on main).

The owner's own Capture relies on today's behavior: recipe specs, Search on,
Factory build results and router tests. Whatever changes for customers must
leave it as it is.

## Decision

- **The README and manifest lead with the tracker:** raise, discuss, spec,
  propose, agree, export, with a worked example that needs nothing else. A "Grow
  into it" table lists the add-ons: the Capture app, Slack, a factory, recipes
  and puddlerouter, Search, stand-in agents and agent review, requests from
  other tools, and model tokens per request.
- **New behavior is a setting on the requests behavior, defaulting to today's.**
  `newSpecKind` (`recipe` by default, or `app`) is the kind of spec a new
  request starts with (#131). The tracker setup sets `newSpecKind=app` and
  `searchRegistry=false`. Nothing stored is read differently.
- **Without a factory, a builder records the delivered version by hand**
  (`record_delivery`: a version label, an optional https link and a note), and
  the outcome owner's acceptance test of that version releases the request, as
  it does for a factory's published build (#132). Released still means the
  person who asked confirmed every acceptance criterion; only the
  `build-result/v2` file is replaced. A delivery is kept with the request's
  build results, as Capture's own record, not a file contract. A version label
  is used once per request, as an acceptance test counts for its label; only the
  identical delivery may be recorded under it again (#138). It is only for
  general (app) specs: a recipe spec is still released only on a build result
  with its published recipe and a router test, so a desk with a factory and
  recipes is unchanged. Since #145 a recipe's build result keeps the same
  once-per-request label rule, as a router test counts for its label too: only
  the same build, perhaps built later, may reuse a label.
- **ADR-0007 to ADR-0020 come onto main** from the `puck/docs` branch, where
  they were drafted on 29 Nov from records of shipped decisions, so later ADRs
  no longer cite records that aren't here.

## Consequences

**Good:**

- A customer can set Capture up and take a request from raised to agreed and
  exported, following the README alone, without meeting puddlerouter, Factory or
  Search.
- Existing setups don't change: every new setting defaults to what they do
  today.

**Trade-offs:**

- A delivery is the builder's word that something was delivered, as an
  acceptance test is the outcome owner's: Capture checks neither against
  anything outside it.
- Slack and the Capture app name the new step with its command for now; a form
  for it there would be a later change.
- Anything that reads Capture's stored requests directly, rather than through
  its methods, can now meet a build-results entry that is a delivery
  (`apiVersion: capture/delivery`) with no extension or build ref.
- The tracker setup needs two settings. Changing the defaults instead would
  change the owner's own Capture and go against ADR-0027 CX1 and CX4.
- The spec kind is stored as `app`, Factory's word, but shown to people as
  general requirements: "General requirements, released on the acceptance test"
  in the spec form and "General requirements (kind app)" in the exported
  Markdown (the owner, CT2 (a), #131). The data and `outcome-spec/v1` don't
  change. The owner added: "it'll always be in swamp even if not using a
  factory", so a tracker is never described as running outside swamp.
