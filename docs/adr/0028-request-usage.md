# ADR-0028: Each request records the model tokens spent on it

## Status

Accepted (2026-12-11). Proposed on 2026-12-06, when the owner asked for Claude
usage per request, kept in Capture and shown on the request page, so he can work
through as many requests a day as his weekly Claude subscription allows. It
shipped in 2026.12.06.2, and the owner accepted it on 11 Dec 2026 with his
answer U4 (a) on issue #109, which also settled how records are read.

## Context

Claude is spent on requests in several places, and nothing adds it up per
request:

- **Amp threads**, which use his Claude subscription through Amp. The owner
  works the queue in one shared thread, in batches, so one thread covers many
  requests. Amp records each thread's tokens, and
  `amp threads usage <thread> --details` reports them by model for any window
  (`--start`, `--end`).
- **cli-agent runs on the Mac**: stand-in turns and spec reviews, through
  `@mgreten/cli-agent`. Each `invokeAndParse` writes an invocation record with
  its `invocationId`, `model`, `invokedAt` and `tokens` (`input`, which counts
  cache reads, `output`, `cacheRead`, `cacheWrite`). Amp can't see these.
- **Dredge's desk timers**, on the same subscription, which raise most new
  drafts. Dredge is its own repository.

Anthropic doesn't publish how a weekly limit counts tokens, and a batch thread's
tokens are mostly cache reads (3.6M of 3.9M in one day's thread), which likely
count for much less. So Capture records the counts as they were reported, by
kind, rather than one number that hides the split.

## Decision

- **A usage record per run, beside the request, not on it.** The requests
  behavior gains a `usage` data spec: `usage-<request id>-<key>`, where the key
  is a hash of the source and ref. It holds the request, the `source` (`amp`,
  `cli-agent`, or another such as `dredge`), the caller's `ref` for the run, a
  `purpose`, each model's `input`, `output`, `cacheRead` and `cacheWrite` (null
  when not reported), when it started and ended (`spentAt`, the day it counts
  on), and who recorded it. Recording one never changes the request, its version
  or when it was last updated, so the lists' "newest first" order isn't upset by
  bookkeeping.
- **One method, `record_usage`, for every caller.** It takes the tokens one of
  three ways: `model` and `tokens` as a cli-agent invocation gives them, a
  `models` list, or `ampUsage`, the text `amp threads usage --details` printed,
  read for its window and its Models table. Text it can't read is refused, never
  recorded as zero, and so is `tokens` with none of its four counts (#109). Amp
  reports cache reads for the whole window, so they are kept only when one model
  ran.
- **The same source and ref again replaces the record**, so a batch thread
  measured again over a longer window doesn't count twice. Only whoever recorded
  the run may replace it; anyone else is refused (#109).
- **Who may record:** anyone who can read the request, and a stand-in agent for
  its own turn, since recording tokens decides nothing. A stand-in may record
  only on a request it is on, or one where the rule gives it a turn now (#109).
  It isn't required to be on the request: when its turn is refused, it hasn't
  joined, but its tokens were still spent.
- **The stand-in and review workflows report their own runs.** Each gains a
  `record_usage` step after the agent answers, as the stand-in or reviewer, from
  the invocation's outputs. It is its own step, so the turn or review is
  recorded even if it fails.
- **Amp threads report by window.** At the end of a request's piece of a batch,
  the thread runs `amp threads usage` for the time it spent on that request and
  passes the text to `record_usage`, with the thread and window start as `ref`.
- **The page** shows each request's runs and total under "Model tokens". The
  list shows the last 7 days, today first, each day's tokens, cache reads,
  requests and runs, and the 7 days' total, counted in the page's own time zone.
- **Every record is kept, and the page reads only what it shows** (#109, the
  owner's U4 (a)). The list asks swamp only for records spent in the last 8 days
  (its 7, and one more for time zones), with `attributes.spentAt` in the query.
  A request's page asks only for that request's own records, with
  `attributes.requestId`, so its total stays all-time. Keeping records for a set
  time, or folding old runs into one total, were the other options; both lose or
  reshape history, and neither was needed at today's volume.

## Consequences

**Good:**

- One place shows what each request cost, whatever ran the model
- Totals per day and per week come from the same records, and the split by kind
  stays visible
- Nothing about a request's rules, spec hash or contracts changes

**Trade-offs:**

- Capture records only what callers report. A run that never calls
  `record_usage`, such as Dredge's intake until Dredge does, is missing, and the
  totals undercount
- An Amp batch thread is split by time window, so its tokens are only as right
  as the windows the thread gives. Time between requests counts for none
- The workflows read `invocationId`, `model`, `tokens` and `invokedAt` from the
  agent behavior's output, as `@mgreten/cli-agent` writes them. A provider that
  reports no tokens records nothing for that run, so the totals undercount it.
  Until 9 Dec 2026 (#84) it failed the `record_usage` step, and so the run;
  since then the workflows pass what the agent left out as null, and
  `record_usage` with no `tokens`, `models` or `ampUsage` records nothing and
  says so
- A failed agent run isn't recorded, though it may have spent tokens
- The list notices a new record only when it was spent in the last 8 days. A run
  recorded with an older `spentAt` shows on its request's page the next time
  that page is opened
- Usage isn't in `capture-snapshot/v1`, so a move to another repository leaves
  it behind
