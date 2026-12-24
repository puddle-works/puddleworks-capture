# ADR-0032: The app builds with Bun, and checks and tests with Deno

## Status

Accepted (2026-12-14), for issue #112. On 10 Dec 2026 the owner asked for the
browser app's build and tests to move from Bun to Deno (BDN (a)). Removing Bun
entirely turned out not to be possible, so on 14 Dec 2026 he chose to move the
type check and tests to Deno and keep Bun only for `swamp app build` and
publishing (C112 (a)).

## Context

Everything in Capture is type-checked, linted and tested with Deno, except the
browser app in `extensions/apps/capture`. It had its own `tsconfig.json`, a
`tsc --noEmit` check, a `bun test` script with no tests behind it, and
`@types/bun` and `typescript` in its `package.json`. So contributors and CI
needed Bun, and a second type checker, just to check code that mostly lives in
`extensions/models/_lib` and is already checked with Deno.

swamp itself ties apps to Bun, checked against swamp 20261124.144210.0:

- `swamp app build` runs Vite with `bun`, and fails without it ("swamp app needs
  Bun on your PATH").
- The publish audit requires the app's `bun.lock` to pin its dependencies, and
  refuses other lockfiles ("apps build with Bun only").

## Decision

- The app's source is type-checked with `deno check`, using the repository's
  `deno.json`, which maps `@swamp-club/app-sdk` to the SDK that
  `swamp app build` writes into `.swamp-platform/` and adds the browser's DOM
  types.
- The app's tests stay in `tests/app_test.ts` and run with `deno test`.
- `tsconfig.json`, the `check` and `test` scripts, and `@types/bun` and
  `typescript` are removed. `package.json` keeps only what the build needs:
  `preact`, `zod` and `vite`. Bun, its `mise.toml` entry and `bun.lock` stay for
  `swamp app build` and the publish audit.

## Consequences

- Nobody needs Bun to check or test the app; Bun is needed only to build it,
  which anyone publishing needs swamp for anyway.
- The type check still needs a build first, because the SDK it reads is written
  by `swamp app build`. CI's `swamp` job builds, then runs `deno check`.
- `vite.config.ts` is no longer type-checked. It is short, and the build fails
  if it is wrong.
- If swamp later builds apps without Bun, the rest of Bun can go with a change
  to the build step alone.
