/**
 * Asking Search what already exists for a new request. Search is its own
 * swamp extension: Capture runs its `find` method as a separate swamp run,
 * with a timeout, and keeps the `puddleworks.dev/search-result/v1` it writes.
 * Capture shares no code with it and never reads its stored data; this file
 * holds Capture's own copy of the result contract.
 *
 * A Search that fails, times out or isn't installed is recorded as such
 * (`ok: false`, with `setUp: false` when it isn't installed) and never stops a
 * request being logged.
 *
 * @module
 */
import { z } from "npm:zod@4.6.7";
import type { RegistrySearch } from "../domain/index.ts";

/** The result format Capture reads. */
export const SEARCH_RESULT_FORMAT = "puddleworks.dev/search-result/v1";

/** Result of running one `swamp` command. */
export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
}
/**
 * Runs `swamp <args>` in the repository `cwd`; the real one is swampExec,
 * tests use a fake.
 */
export type Exec = (args: string[], cwd: string) => Promise<ExecResult>;

/** The most candidates asked for, as the router kept. */
export const MAX_CANDIDATES = 3;

/** Longest Capture waits for Search, start-up included. */
export const SEARCH_TIMEOUT_MS = 20_000;

/** A behavior name; anything else never becomes an argument. */
const BEHAVIOR_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;

/** Text of at most `max` characters. */
const text = (max: number) => z.string().max(max);

/** Facts about a candidate: at most 50, and 10,000 characters as JSON. */
const Facts = z.record(text(100), z.unknown())
  .refine((f) => Object.keys(f).length <= 50, "has more than 50 facts.")
  .refine(
    (f) => (JSON.stringify(f)?.length ?? 0) <= 10_000,
    "is over 10,000 characters as JSON.",
  );

// Every field is bounded, so an answer too big to keep is refused (ok: false)
// rather than stored on the request. A name is never longer than a candidate
// extension may be. A barrier's text has room for Search's longest, which
// names up to 20 unreadable review files of up to 120 characters each.
const SearchResultSchema = z.object({
  format: z.literal(SEARCH_RESULT_FORMAT),
  ref: text(200).nullable().default(null),
  query: text(2_000),
  scope: z.object({
    collectives: z.array(text(100)).max(50),
    registry: z.boolean(),
  }),
  filters: z.object({
    label: text(200),
    contentType: text(200),
    licensed: z.boolean(),
  }),
  searchedAt: text(100),
  ok: z.boolean(),
  found: z.array(z.object({
    name: text(200),
    description: text(2_000),
    labels: z.array(text(100)).max(50),
    fromCollective: z.boolean(),
    version: text(100).nullable(),
    facts: Facts.nullable(),
    barriers: z.array(z.object({ key: text(100), text: text(4_000) })).max(20),
  })).max(20),
  hint: z.object({
    suggestion: z.enum(["reuse", "smoosh", "create"]),
    verdicts: z.array(text(100)).max(20),
    reason: text(2_000),
  }).nullable(),
});

/** Read a search-result/v1; throws when it is another format or malformed. */
export function parseSearchResult(raw: unknown): RegistrySearch {
  return SearchResultSchema.parse(raw);
}

/**
 * Asks the Search behavior named `behavior` about `text`, quoting `ref` so
 * Search's log can be matched to the request. It runs in `repoDir`, the
 * repository Capture runs in, where its Search behavior is.
 */
export async function askSearch(
  text: string,
  ref: string,
  exec: Exec,
  behavior: string,
  now: string,
  repoDir: string,
): Promise<RegistrySearch> {
  const failed: RegistrySearch = {
    format: SEARCH_RESULT_FORMAT,
    ref,
    query: text,
    filters: { label: "", contentType: "", licensed: false },
    searchedAt: now,
    ok: false,
    found: [],
    hint: null,
  };
  if (!BEHAVIOR_NAME.test(behavior)) return failed;
  try {
    const res = await exec([
      "behavior",
      "run",
      behavior,
      "find",
      "--input",
      JSON.stringify({ text, max: MAX_CANDIDATES, barriers: true, ref }),
      "--literal-inputs",
      "--json",
    ], repoDir);
    if (res.code !== 0) {
      return notFound(res.stderr) ? { ...failed, setUp: false } : failed;
    }
    const out = JSON.parse(res.stdout) as { dataArtifacts?: unknown };
    const artifact = Array.isArray(out.dataArtifacts)
      ? out.dataArtifacts.find((a) => a?.name === "result")
      : undefined;
    return parseSearchResult(artifact?.attributes);
  } catch {
    return failed;
  }
}

/**
 * Whether swamp's error output says the behavior doesn't exist: it prints
 * `{"error": "Behavior not found: …", "code": "model_not_found"}`.
 */
function notFound(stderr: string): boolean {
  try {
    return JSON.parse(stderr)?.code === "model_not_found";
  } catch {
    return false;
  }
}

/**
 * Runs the `swamp` on the path in `cwd`, stopping it after SEARCH_TIMEOUT_MS.
 * Arguments are never joined into a shell line.
 */
export const swampExec: Exec = async (args, cwd) => {
  // swamp-quality-ignore deno-command
  const out = await new Deno.Command("swamp", {
    args,
    cwd,
    stdin: "null",
    stdout: "piped",
    stderr: "piped",
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  }).output();
  const dec = new TextDecoder();
  return {
    code: out.code,
    stdout: dec.decode(out.stdout),
    stderr: dec.decode(out.stderr),
  };
};

/** What capture.ts asks Search with; a test swaps `exec` for a fake. */
export const searchCli: { exec: Exec } = { exec: swampExec };
