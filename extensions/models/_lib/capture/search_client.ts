/**
 * Asking Search what already exists for a new request. Search is its own
 * swamp extension: Capture runs its `find` method as a separate swamp run,
 * with a timeout, and keeps the `puddleworks.dev/search-result/v1` it writes.
 * Capture shares no code with it and never reads its stored data; this file
 * holds Capture's own copy of the result contract.
 *
 * A Search that fails, times out or isn't installed is recorded as such
 * (`ok: false`) and never stops a request being logged.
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
/** Runs `swamp <args>`; the real one is swampExec, tests use a fake. */
export type Exec = (args: string[]) => Promise<ExecResult>;

/** The most candidates asked for, as the router kept. */
export const MAX_CANDIDATES = 3;

/** Longest Capture waits for Search, start-up included. */
export const SEARCH_TIMEOUT_MS = 20_000;

/** A behavior name; anything else never becomes an argument. */
const BEHAVIOR_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;

const SearchResultSchema = z.object({
  format: z.literal(SEARCH_RESULT_FORMAT),
  ref: z.string().nullable().default(null),
  query: z.string(),
  scope: z.object({
    collectives: z.array(z.string()),
    registry: z.boolean(),
  }),
  filters: z.object({
    label: z.string(),
    contentType: z.string(),
    licensed: z.boolean(),
  }),
  searchedAt: z.string(),
  ok: z.boolean(),
  found: z.array(z.object({
    name: z.string(),
    description: z.string(),
    labels: z.array(z.string()),
    fromCollective: z.boolean(),
    version: z.string().nullable(),
    facts: z.record(z.string(), z.unknown()).nullable(),
    barriers: z.array(z.object({ key: z.string(), text: z.string() })),
  })),
  hint: z.object({
    suggestion: z.enum(["reuse", "smoosh", "create"]),
    verdicts: z.array(z.string()),
    reason: z.string(),
  }).nullable(),
});

/** Read a search-result/v1; throws when it is another format or malformed. */
export function parseSearchResult(raw: unknown): RegistrySearch {
  return SearchResultSchema.parse(raw);
}

/**
 * Asks the Search behavior named `behavior` about `text`, quoting `ref` so
 * Search's log can be matched to the request.
 */
export async function askSearch(
  text: string,
  ref: string,
  exec: Exec,
  behavior: string,
  now: string,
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
    ]);
    if (res.code !== 0) return failed;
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
 * Runs the `swamp` on the path, stopping it after SEARCH_TIMEOUT_MS.
 * Arguments are never joined into a shell line.
 */
export const swampExec: Exec = async (args) => {
  // swamp-quality-ignore deno-command
  const out = await new Deno.Command("swamp", {
    args,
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
