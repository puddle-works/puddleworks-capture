# ADR-0019: The Capture app shows the page in swamp, sends nothing out, and acts as whoever is signed in

## Status

Accepted (2026-11-27). Built in three releases: 2026.11.24.2 (PR #52, the page
as a read-only Swamp app), 2026.11.25.1 (PR #53, "Viewing as" and Recent
changes) and 2026.11.27.1 (PR #54, steps as the signed-in person). Drafted as an
ADR on 2026-11-29 from those records.

## Context

The page [ADR-003](ADR-003-capture-swamp-extension.md) chose only reads, and
ADR-003 recorded the cost: `as` is a claim, not a proof, and "opening Capture
wider would need swamp serve with grants, or ADR-002's sign-in back". Swamp
added apps, shown in `swamp dashboard` and under `swamp serve`.

The records give these reasons for how the app is built:

- **It sends nothing out** because "Capture holds people's emails" (README).
- **It acts as the signed-in person** so that "nothing the app sends can make it
  act as someone else" (README, PR #54).

**Rationale not recorded** for making the app take steps at all (2026.11.27.1),
which goes beyond ADR-003's read-only page.

## Decision

- **The same page as a Swamp app**, `@puddleworks/capture`, reusing the web
  behavior's page components. It asks only for `data:read` and one workflow,
  `@puddleworks/capture-app-step`, and no methods.
- **It sends nothing to any site.** Its page policy is
  `connect-src 'none'; img-src data:`, closing the https loads swamp allows
  apps. `tests/app_test.ts` fails if the app asks for more, the policy loosens,
  or its code calls a site or navigates.
- **Steps run as the swamp serve login.** Each person has their serve login
  (`principal`) in the people list. Each step is a run of
  `@puddleworks/capture-app-step`, which passes `run.initiatedBy` to Capture's
  `app_step`. No input names who acts. An unknown or missing login is refused,
  and so is the local dashboard. A login belongs to one person, never a
  stand-in.
- **The app offers the Slack app's steps with its guards**: Agree names the
  version shown, and Record build takes only JSON for the request or an https
  URL.
- **Users get `run` on the step workflow, not on the requests behavior**, since
  that would let them run any method naming anyone.
- On the local dashboard, with no login, "Viewing as" only shows a person's
  steps and the command that takes each.

## Consequences

**Good:**

- Outcome owners can take their steps in a browser, as themselves, with swamp
  serve's sign-in.
- Capture's data can't leave through the app.

**Trade-offs:**

- Everyone who can open the app sees every request and everyone's email.
- Operators must re-approve the app when its capability changes, and grant `run`
  on the step workflow.
- The policy also blocks `swamp app dev`'s hot reload.
- The `web` behavior stays for now (PR #52), so there are two ways to show the
  page.

## Question for the owner

Why did the app move from read-only to taking steps? It's recorded what it does
and how it's kept safe, but not why.
