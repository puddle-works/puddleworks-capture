# 0024: The Capture app brings in stand-ins as the Slack app does

## Status

Accepted (2026-11-30). The owner chose this on 30 Nov (C2, option a), and
confirmed the two choices below the same day: a role with no stand-in named
brings in no turn, as in Slack, and only the person who holds both roles on a
request runs its catch-up.

## Context

When one person is both requester and builder on a request, a stand-in agent
plays the other role. The Slack app (`extensions/models/_lib/slack/app.ts`)
brings one in after a person's step, and the Capture app has done the same since
release 2026.11.27.2. PR #55 listed two ways the app still differed from Slack:

1. Slack's poll also brings in a turn when a revision or a failed router test
   arrives from somewhere else, such as the command line. Its thread record for
   each request keeps the status and router test count it last saw. A first look
   only notes them, and then a new router test that didn't answer every phrase
   (`router_test`), or a move to waiting for agreement on a revision of an
   agreed spec (`revision`), brings in one turn. The Capture app brought in
   none.
2. Slack takes the stand-in named by its `builderAgentAs` or `requesterAgentAs`
   setting, and brings in none for a role with no one named. The Capture app
   took the first stand-in for the role by email.

The app can't poll the way Slack does. It runs only while someone has it open,
and it acts only through `@puddleworks/capture-app-step`, as the person signed
in to swamp serve.

## Decision

- The requests behavior gains `builderAgentAs` and `requesterAgentAs`, named and
  used as on the Slack behavior. `app_stand_in` brings in only the stand-in
  named for the role. It brings in none when no one is named, or when the person
  named isn't a stand-in for that role. Slack would start a turn that Capture
  then refuses.
- While `standInAgent` is set, `app_stand_in` keeps `stand-in-seen-<id>` (status
  and router test count) and compares it on each call, as Slack's sync does. A
  revision or failed router test found that way takes the place of the step's
  own point. The first look only notes where the request is. (Since changed by
  issue #71: a change a turn answers counts as seen only once
  `record_stand_in_turn` records that turn, so one whose turn fails, such as on
  a busy agent, is still due at the next look.)
- The step workflow gains a `catchUp` step that takes no step of its own. The
  app runs it when one of the viewer's own one-person requests has moved on from
  what Capture noted. It tries each state once while the app is open, one run at
  a time. (Since issue #72, Capture itself refuses the `catchUp` step, and
  `app_stand_in`'s catch-up, from anyone but the request's owner; before, only
  the app kept to that.)
- The stand-in lock and its 30-minute claim are unchanged. (Since changed by
  [ADR-0026](0026-stand-in-turn-timeout.md): each turn has its own timeout, and
  its claim lasts 5 minutes longer.)

## Consequences

- With `standInAgent` set, the app needs `builderAgentAs` and `requesterAgentAs`
  too, or it brings in no stand-in. Stand-ins are off everywhere today, so
  nothing changes for existing requests until someone turns them on.
- A change made elsewhere brings in a turn only once the request's owner opens
  the app, and only on requests the app has noted. A request is noted the first
  time someone takes a step on it in the app with stand-ins on. Slack, polling
  on its own, has neither limit.
- With stand-ins off, the app writes no seen records. Since issue #74, Capture
  also removes a request's seen record when the request closes, and while
  `standInAgent` is blank, `app_stand_in` removes the record of each request the
  app looks at. Records left from when stand-ins were last on cost one catch-up
  step each, which brings in no one, and then the app runs none. Turned on
  again, stand-ins start fresh: the first look only notes where a request is, as
  above. The owner chose to clear rather than keep the records (SB74 (a)), and
  to leave records of requests closed before the change (OC74 (a)).
- The app's and Slack's records are separate, so with both running, both may
  bring in a turn for the same change, as both already do after a step.
