// What a request has cost in model tokens: each run that spent them on it,
// as whatever ran the model reported it. Kept beside the request, not on it,
// so recording a run never changes the request or when it was last updated.
import { z } from "npm:zod@4.6.7";
import { DomainError } from "./errors.ts";

/**
 * One model's tokens in one run. `input` counts cache reads, as Claude Code
 * (through @mgreten/cli-agent) and Amp both report it; `cacheRead` says how
 * many of them were. A count the source didn't report is null.
 */
export interface ModelUsage {
  model: string;
  input: number;
  output: number;
  cacheRead: number | null;
  cacheWrite: number | null;
}

/** One run that spent tokens on a request. */
export interface UsageRecord {
  requestId: string;
  /** What ran the model and reported it, such as `amp` or `cli-agent`. */
  source: string;
  /** The caller's own name for the run, unique within the source. */
  ref: string;
  /** What the run was for, such as "builder stand-in turn"; "" if not said. */
  purpose: string;
  models: ModelUsage[];
  /** When the run began; null when the source didn't say. */
  startedAt: string | null;
  /** When it ended; the day it counts on. */
  spentAt: string;
  recordedBy: string;
  /** Their name then: a stand-in reporting its own turn isn't on the request. */
  recordedByName: string;
  recordedAt: string;
}

const count = z.number().int().min(0).max(1e12);
const SOURCE = /^[a-z][a-z0-9-]{0,39}$/;

export const ModelUsageSchema = z.object({
  model: z.string().trim().min(1).max(100),
  input: count,
  output: count,
  cacheRead: count.nullable().default(null),
  cacheWrite: count.nullable().default(null),
});

/** What a caller reports: the run, and its tokens one of three ways. */
export const UsageReportSchema = z.object({
  source: z.string().regex(
    SOURCE,
    "Name the source in lower case, such as amp or cli-agent.",
  ),
  ref: z.string().trim().min(1).max(300),
  purpose: z.string().trim().max(200).default(""),
  /** cli-agent's way: one model, and its invocation's `tokens`. */
  model: z.string().trim().min(1).max(100).optional(),
  // Token counts, not secrets: marking them sensitive would vault the counts the page shows.
  // swamp-quality-ignore credentials-sensitive-field
  tokens: z.looseObject({
    input: count.optional(),
    output: count.optional(),
    cacheRead: count.optional(),
    cacheWrite: count.optional(),
  }).optional(),
  /** Several models' tokens, as JSON. */
  models: z.array(ModelUsageSchema).min(1).max(20).optional(),
  /** The text of `amp threads usage <thread> --details --start … --end …`. */
  ampUsage: z.string().max(50_000).optional(),
  startedAt: z.iso.datetime({ offset: true }).optional(),
  spentAt: z.iso.datetime({ offset: true }).optional(),
});
export type UsageReport = z.input<typeof UsageReportSchema>;

/**
 * The record for a report, worked out from whichever way it gave its tokens.
 * An Amp report gives its own start and end, unless the caller says them.
 */
export function usageRecord(
  report: z.infer<typeof UsageReportSchema>,
  requestId: string,
  recordedBy: { userId: string; name: string },
  at: string,
): UsageRecord {
  const ways = [
    report.tokens !== undefined || report.model !== undefined,
    report.models !== undefined,
    report.ampUsage !== undefined,
  ].filter(Boolean).length;
  if (ways !== 1) {
    throw new DomainError(
      "invalid_input",
      "Give the tokens one way: model and tokens, models, or ampUsage.",
    );
  }
  let models: ModelUsage[];
  let startedAt = report.startedAt ?? null;
  let spentAt = report.spentAt;
  if (report.ampUsage !== undefined) {
    const amp = parseAmpUsage(report.ampUsage);
    models = amp.models;
    startedAt ??= amp.start;
    spentAt ??= amp.end ?? undefined;
  } else if (report.models !== undefined) {
    models = report.models;
  } else {
    if (!report.model || !report.tokens) {
      throw new DomainError("invalid_input", "Give both model and tokens.");
    }
    const t = report.tokens;
    if (
      [t.input, t.output, t.cacheRead, t.cacheWrite].every((n) =>
        n === undefined
      )
    ) {
      throw new DomainError(
        "invalid_input",
        "The tokens have none of input, output, cacheRead or cacheWrite, so there is no run to record. Leave tokens out when the agent reported none.",
      );
    }
    models = [{
      model: report.model,
      input: t.input ?? 0,
      output: t.output ?? 0,
      cacheRead: t.cacheRead ?? null,
      cacheWrite: t.cacheWrite ?? null,
    }];
  }
  return {
    requestId,
    source: report.source,
    ref: report.ref,
    purpose: report.purpose,
    models,
    startedAt: startedAt === null ? null : new Date(startedAt).toISOString(),
    spentAt: new Date(spentAt ?? at).toISOString(),
    recordedBy: recordedBy.userId,
    recordedByName: recordedBy.name,
    recordedAt: at,
  };
}

/**
 * Throws when `previous`, the record already kept for this source and ref,
 * was recorded by someone else: only whoever recorded a run may replace it.
 */
export function requireSameRecorder(
  previous: Record<string, unknown> | null,
  record: UsageRecord,
): void {
  if (!previous || previous.recordedBy === record.recordedBy) return;
  throw new DomainError(
    "not_allowed",
    `${
      String(previous.recordedByName)
    } recorded ${record.source} ${record.ref} on this request, so only they can replace it.`,
  );
}

const NUMBER = "([\\d,]+)";
const num = (s: string) => Number(s.replaceAll(",", ""));

/**
 * Reads the text `amp threads usage <thread> --details` prints: its scope,
 * and each model's input and output from the Models table. Amp gives cache
 * reads and writes for the whole report, not per model, so they are kept
 * only when one model ran. Refuses text it can't read, rather than guess.
 */
export function parseAmpUsage(text: string): {
  start: string | null;
  end: string | null;
  models: ModelUsage[];
} {
  const unreadable = (what: string) =>
    new DomainError(
      "invalid_input",
      `ampUsage isn't the text of amp threads usage --details: ${what}.`,
    );
  const scope = /^Scope: (\S+) to (\S+) \(end exclusive\)/m.exec(text);
  const input = new RegExp(`^Input tokens: ${NUMBER}(?: \\((.*)\\))?`, "m")
    .exec(text);
  if (!input) throw unreadable("it has no Input tokens line");
  const cacheRead = new RegExp(`${NUMBER} cache reads?`).exec(input[2] ?? "");
  const cacheWrite = new RegExp(`${NUMBER} cache (?:writes?|creation)`)
    .exec(input[2] ?? "");

  const from = text.search(/^## Models\s*$/m);
  if (from < 0) throw unreadable("it has no Models table");
  const rest = text.slice(from).split("\n").slice(1).join("\n");
  const next = rest.search(/^## /m);
  const table = next < 0 ? rest : rest.slice(0, next);
  const rows = table.split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("|"))
    .map((line) => line.slice(1, -1).split("|").map((c) => c.trim()));
  const [head, , ...body] = rows;
  const column = (name: string) =>
    head?.findIndex((c) => c.toLowerCase() === name) ?? -1;
  const [m, i, o] = [column("model"), column("input"), column("output")];
  if (m < 0 || i < 0 || o < 0) {
    throw unreadable("its Models table has no Model, Input and Output");
  }
  const one = body.length === 1;
  const models = body.map((cells) => {
    if (!/^[\d,]+$/.test(cells[i] ?? "") || !/^[\d,]+$/.test(cells[o] ?? "")) {
      throw unreadable(`its Models row for ${cells[m]} has no token counts`);
    }
    return {
      model: cells[m],
      input: num(cells[i]),
      output: num(cells[o]),
      cacheRead: one && cacheRead ? num(cacheRead[1]) : null,
      cacheWrite: one && cacheWrite ? num(cacheWrite[1]) : null,
    };
  });
  if (models.length === 0) throw unreadable("its Models table is empty");
  return { start: scope?.[1] ?? null, end: scope?.[2] ?? null, models };
}

/** The tokens a run spent: input (cache reads among it), output and cache writes. */
export function usageTokens(models: ModelUsage[]): number {
  return models.reduce(
    (sum, m) => sum + m.input + m.output + (m.cacheWrite ?? 0),
    0,
  );
}

/** One day's spend over every request. */
export interface UsageDay {
  /** YYYY-MM-DD, in the time zone `dayOf` reads it in. */
  day: string;
  tokens: number;
  /** How many of them were cache reads, as far as reported. */
  cacheRead: number;
  runs: number;
  /** How many requests it was spent on. */
  requests: number;
}

/**
 * The last `days` days up to and including `now`'s, newest first, each with
 * what was spent on it. `dayOf` names a time's day, so the page counts days
 * where it runs. A day with nothing spent is still listed, at 0.
 */
export function usageByDay(
  records: UsageRecord[],
  now: Date,
  dayOf: (at: Date) => string,
  days = 7,
): UsageDay[] {
  const list: UsageDay[] = [];
  // Count back calendar days from today's, at noon UTC, so no time zone or
  // clock change can skip or repeat one.
  const noon = Date.parse(`${dayOf(now)}T12:00:00Z`);
  for (let n = 0; n < days; n++) {
    const day = new Date(noon - n * 86_400_000).toISOString().slice(0, 10);
    const on = records.filter((r) => dayOf(new Date(r.spentAt)) === day);
    list.push({
      day,
      tokens: on.reduce((sum, r) => sum + usageTokens(r.models), 0),
      cacheRead: on.reduce(
        (sum, r) => sum + r.models.reduce((s, m) => s + (m.cacheRead ?? 0), 0),
        0,
      ),
      runs: on.length,
      requests: new Set(on.map((r) => r.requestId)).size,
    });
  }
  return list;
}
