# ADR-0015: A logged request is owned by the person who asked, not the logging bot

## Status

Accepted (2026-11-09). Built in PR #37 (issue #17). Drafted as an ADR on
2026-11-29 from those records.

## Context

Issue #17: `@puddleworks/capture-log-request` created the request as the
`capture` behavior's `defaultAs`. A client that logs automatically, such as
puddlerouter, sets that to a bot account, so the bot owned everything it logged.
"That makes the end of the lifecycle meaningless": every owner's step had to be
taken by acting as the bot, and "proposing and then agreeing checks nothing,
because nobody who asked for the outcome ever signs off on the spec."

## Decision

- **An optional `requester`** on `create_request` and the log-request workflow:
  the email of the person who asked, who must be in the people list. They become
  the outcome owner.
- **Where it came from is kept.** `loggedBy` records the logging account and
  `sourceRef`, shown in the history. The bot isn't a participant.
- **Idempotency is unchanged**: the key is still the logging account's plus
  `sourceRef`.
- **An unknown requester is refused** before anything is created. Without
  `requester`, logging behaves as before.
- **`transfer_ownership`** hands a draft or open request to someone on the
  people list. Only the outcome owner can; the old owner stays as an observer.
  Builders can't transfer a bot-owned request, "because Capture has no notion of
  a bot; the bot's owner can" (PR #37).

## Consequences

**Good:**

- The person who asked signs off on the spec, as themselves.

**Trade-offs:**

- A client must know who sent the turn to pass `requester`; that is built on
  puddlerouter's side (PR #37).
- Handing over a bot-owned request means acting as the bot.
