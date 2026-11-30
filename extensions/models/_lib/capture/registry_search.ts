/**
 * The registry search every new request gets: the content words of what was
 * asked, sent to `swamp extension search` with deterministic filters only,
 * and a hint from what it found whether to reuse, smoosh or create.
 *
 * Moved from puddlerouter's searchExtensions (puddlerouter.ts, 2026.11.10.3),
 * so requests that don't come through the router, such as `capture:` turns
 * and Dredge intake, get candidates too. It searches swamp's registry and
 * keeps no index of its own.
 *
 * @module
 */
import type { RegistrySearch, ReuseHint } from "../domain/index.ts";

/** Result of running one `swamp` command. */
export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
}
/** Runs `swamp <args>`; the real one is swampExec, tests use a fake. */
export type Exec = (args: string[]) => Promise<ExecResult>;

/** The registry's content types, as `swamp extension search` takes them. */
export const CONTENT_TYPES = [
  "behaviors",
  "workflows",
  "vaults",
  "datastores",
  "reports",
] as const;

/** Deterministic filters on the search, each a `swamp extension search` flag. */
export interface SearchFilters {
  /** `--label`; blank for any. */
  label: string;
  /** `--content-type`; blank for any. */
  contentType: "" | (typeof CONTENT_TYPES)[number];
  /** `--licensed`: only extensions that declare a licence. */
  licensed: boolean;
}

/** The most candidates kept, as the router kept. */
export const MAX_CANDIDATES = 3;

/** Scopes whose extensions are ours, so a fit becomes a recipe in its own repo. */
export const OUR_SCOPES = ["@puddleworks"];

/** The label of an extension that ships puddlerouter recipes. */
const RECIPE_LABEL = "puddlerouter-recipe";

const STOPWORDS = new Set(
  `all and any about are can could did does for from get give had has have how
  its list many much show tell that the their there these this those was what
  whats with would you your please our not but which when where who why will
  into out off than then them they been being also just some such only own
  same too very more most other another each every both few`
    .split(/\s+/),
);

/** The content words of what was asked, for searching the registry; at most four. */
export function searchQuery(text: string): string {
  const seen = new Set<string>();
  for (const w of text.toLowerCase().match(/[a-z0-9][a-z0-9_-]*/g) ?? []) {
    if (w.length < 3 || STOPWORDS.has(w) || /^\d+$/.test(w)) continue;
    seen.add(w);
  }
  return [...seen].slice(0, 4).join(" ");
}

/** The `swamp` arguments for one search, flags only for the filters set. */
export function searchArgs(query: string, filters: SearchFilters): string[] {
  return [
    "extension",
    "search",
    query,
    ...(filters.label ? ["--label", filters.label] : []),
    ...(filters.contentType ? ["--content-type", filters.contentType] : []),
    ...(filters.licensed ? ["--licensed"] : []),
    "--json",
  ];
}

/**
 * Whether to reuse, smoosh or create, from what the search found, with the
 * verdicts of the Factory's `assess` each could become. It is a hint for the
 * builder: assess decides, once the builder has checked each candidate fits.
 */
export function reuseHint(
  found: RegistrySearch["found"],
  ours: readonly string[] = OUR_SCOPES,
): ReuseHint {
  const recipes = found.filter((f) => f.labels.includes(RECIPE_LABEL));
  if (recipes.length > 0) {
    return {
      suggestion: "reuse",
      verdicts: ["done"],
      reason: `${
        recipes.map((r) => r.name).join(", ")
      } already ships puddlerouter recipes; one may answer it as asked.`,
    };
  }
  if (found.length > 0) {
    const isOurs = (name: string) => ours.some((s) => name.startsWith(`${s}/`));
    const verdicts = [
      ...(found.some((f) => isOurs(f.name))
        ? ["recipe-in-our-extension", "workflow-in-our-extension"] as const
        : []),
      ...(found.some((f) => !isOurs(f.name))
        ? ["recipe-in-pack", "workflow-app"] as const
        : []),
    ];
    return {
      suggestion: "smoosh",
      verdicts,
      reason: `${
        found.map((f) => f.name).join(", ")
      } may do most of it; put a recipe or workflow on top of the one that fits.`,
    };
  }
  return {
    suggestion: "create",
    verdicts: ["build-functionality"],
    reason: "Nothing in the registry matched, so it may need building.",
  };
}

/**
 * Searches the registry for what was asked. A search that fails, or finds
 * nothing to search for, is recorded as such and never stops the request
 * being logged.
 */
export async function searchRegistry(
  text: string,
  exec: Exec,
  filters: SearchFilters,
  now: string,
): Promise<RegistrySearch> {
  const query = searchQuery(text);
  const base = { query, filters, searchedAt: now };
  if (!query) {
    return { ...base, ok: false, found: [], hint: null };
  }
  let rows: unknown;
  try {
    const res = await exec(searchArgs(query, filters));
    rows = res.code === 0
      ? (JSON.parse(res.stdout) as { extensions?: unknown }).extensions
      : undefined;
  } catch {
    rows = undefined;
  }
  if (!Array.isArray(rows)) {
    return { ...base, ok: false, found: [], hint: null };
  }
  const found: RegistrySearch["found"] = [];
  for (const r of rows) {
    if (typeof r?.name !== "string" || found.some((f) => f.name === r.name)) {
      continue;
    }
    found.push({
      name: r.name,
      description: typeof r.description === "string" ? r.description : "",
      labels: Array.isArray(r.labels)
        ? r.labels.filter((l: unknown) => typeof l === "string")
        : [],
    });
    if (found.length === MAX_CANDIDATES) break;
  }
  return { ...base, ok: true, found, hint: reuseHint(found) };
}

/**
 * Runs the `swamp` on the path. Arguments are never joined into a shell line,
 * and a search passes at most four words of `[a-z0-9_-]`.
 */
export const swampExec: Exec = async (args) => {
  // swamp-quality-ignore deno-command
  const out = await new Deno.Command("swamp", {
    args,
    stdin: "null",
    stdout: "piped",
    stderr: "piped",
  }).output();
  const dec = new TextDecoder();
  return {
    code: out.code,
    stdout: dec.decode(out.stdout),
    stderr: dec.decode(out.stderr),
  };
};

/** What capture.ts searches with; a test swaps `exec` for a fake. */
export const registry: { exec: Exec } = { exec: swampExec };
