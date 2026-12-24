# ADR-0036: The weekly triage clears drafts by rule and shortlists the rest

## Status

Proposed (2026-12-18). Built on branch `puck/weekly-triage`, on top of Quick
Agree ([ADR-0035](0035-quick-agree.md)), merged as PR #152 and published in
Capture 2026.12.18.3 with Quick Agree. The owner decided the rules on 18
December 2026 in his answers to the Capture backlog triage plan (T1 a: clear by
rule and list each action on Friday; T3 b: age out after 60 days; T5 c: a
shortlist of 20), and asked for it to be built in his "1a 2a".

## Context

The owner's desk held 364 drafts on 18 December 2026, 352 of them raised by
Dredge, and about 140 more arrive each week. He can read a few dozen a week.
Many are repeats of each other or of requests already agreed, and a few are
one-off commands or extensions already published. Quick Agree lets an agent take
his steps within limits, but something has to decide which steps.

## Decision

- **`planTriage`** decides, for the drafts one person owns, which to clear by
  the first rule that fits: a one-off command ("Recipe wanted:"), an extension
  already published (passed in as `published`), a repeat of a request past draft
  (closed into it, or withdrawn when that one is closed), a repeat of an earlier
  draft (closed into the earliest), and a draft untouched for 60 days that no
  repeat was closed into. A repeat is a title scoring 0.8 or more on the word
  match `find_similar` uses. Since #158, no rule clears a draft that someone was
  added as asking for, on it or on a repeat closed into it; the owner decides
  those. A draft is closed only into a request its owner can read, as
  `close_as_duplicate` requires. One run clears at most `maxClears` drafts (50
  unless set); the rest stay on the shortlist.
- **The rest are ranked** by how many asked (Dredge's sessions, plus requesters
  and repeats counted as `find_similar` counts them: through a chain of repeats,
  each person once by `sourceRef` or email), then Dredge's swampability score,
  then age. The top 20 go on the shortlist, each with a suggestion: submit at 5
  or more asks, otherwise leave.
- **The `triage` method** runs as the Quick Agree agent. With `apply` false, the
  default, it only plans. With `apply` true it takes each step through Quick
  Agree, so each is recorded as the agent's, for the owner, with its rule, and
  Capture's own rules still decide whether it is allowed. It writes
  `triage-latest` with the plan, any step Capture refused, 5 steps picked for
  the owner to check (the same on a rerun the same day), and the message for
  him. The message lists a refused step apart from the cleared ones, with why,
  and a step whose request is gone since the plan is recorded as refused.
- **Quick Agree can close a duplicate** (`quickCloseAsDuplicate`), and `reopen`
  undoes that as it undoes a withdrawal.
- **`@puddleworks/capture-weekly-triage`** runs it; the desk schedules it.

## Consequences

**Good:**

- The owner reads 20 lines and 5 spot checks a week instead of the backlog
- Nothing is deleted: every step is on the request's history and can be
  reopened, and a repeat counts as one more ask on the request that stays
- It agrees nothing, so it works with Quick Agree's agreeing switched off

**Trade-offs:**

- Title matching misses repeats worded differently, and could close two
  different needs with alike titles; the spot checks are there to catch that
- The sessions count is read from the words Dredge writes in a draft's
  description; a draft without them counts as asked once
- Sending the message to the owner and scheduling the run are the desk's job,
  outside Capture
- The weekly triage, like find_similar and the page, looks up a request's
  repeats and requesters by walking every request, and follows each chain of
  repeats, so one run costs about O(n²·d) for n requests and chains d long
  (#160). That is fine at a few hundred requests; building the lookup once per
  run is the fix when desks grow
