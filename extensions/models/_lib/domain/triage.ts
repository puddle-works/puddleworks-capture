// The weekly triage: which of the owner's drafts Quick Agree may clear by
// rule, and a ranked shortlist of the rest for the owner to decide on. It
// only plans; the triage method takes each step with act_for's rules, so
// Capture still checks every one. Mark decided the rules on 18 December
// 2026 (Capture backlog triage T1 a, T3 b, T5 c).
import { isClosed } from "./lifecycle.ts";
import type { Request } from "./model.ts";
import { titleSimilarity } from "./stand_in.ts";

export interface TriageOptions {
  /** The time the plan is for, ISO 8601. */
  now: string;
  /** Extensions already published, such as @puddleworks/branch-check. */
  published?: string[];
  /** How many drafts the shortlist holds; 20 unless set. */
  shortlist?: number;
  /** Days a draft nobody else asked for may sit untouched; 60 unless set. */
  ageOutDays?: number;
  /** How alike two titles must be to count as a repeat; 0.8 unless set. */
  sameScore?: number;
  /** How many of the plan's steps to pick for the owner to check; 5 unless set. */
  spotChecks?: number;
}

/** One step Quick Agree takes for the owner. */
export interface TriageAction {
  id: string;
  number: number | null;
  title: string;
  step: "close_as_duplicate" | "withdraw";
  /** With close_as_duplicate: the request it repeats. */
  of?: { id: string; number: number | null };
  /** The rule, in words; it goes on the request's history. */
  rule: string;
}

/** One draft on the owner's shortlist. */
export interface ShortlistItem {
  id: string;
  number: number | null;
  title: string;
  /** Sessions a tool saw it in, plus added requesters and repeats closed into it. */
  asked: number;
  /** Dredge's swampability score, or null when it gave none. */
  swampability: number | null;
  ageDays: number;
  /** What the agent suggests: (a) submit it for discussion, or (c) leave it. */
  suggestion: "submit" | "leave";
}

export interface TriagePlan {
  actions: TriageAction[];
  shortlist: ShortlistItem[];
  /** Ids of the actions picked for the owner to check. */
  spotChecks: string[];
  /** Drafts left after clearing, the shortlist included. */
  remaining: number;
}

type Numbered = { number: number | null; request: Request };

const DAY = 86_400_000;

function sessionsIn(r: Request): number {
  const m = r.initialDescription.match(/found this in (\d+) agent session/);
  return m ? Number(m[1]) : 1;
}

function swampabilityOf(r: Request): number | null {
  const m = r.initialDescription.match(/swampability (\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
}

/** A stable pseudo-random order, so a rerun of the same week picks the same. */
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  }
  return h >>> 0;
}

/**
 * Plans the week's triage of `ownerId`'s drafts against every request in
 * `all`. A draft is cleared by the first rule that fits, in this order: a
 * one-off command, an extension already published, a repeat of a request
 * past draft, a repeat of an earlier draft, and untouched for ageOutDays
 * with nobody else asking. The rest are ranked by how many asked, then
 * Dredge's score, then oldest first.
 */
export function planTriage(
  all: Numbered[],
  ownerId: string,
  options: TriageOptions,
): TriagePlan {
  const published = new Set(options.published ?? []);
  const sameScore = options.sameScore ?? 0.8;
  const ageOut = (options.ageOutDays ?? 60) * DAY;
  const now = Date.parse(options.now);
  const byNumber = (a: Numbered, b: Numbered) =>
    (a.number ?? Infinity) - (b.number ?? Infinity);
  const drafts = all
    .filter((s) =>
      s.request.status === "draft" && s.request.outcomeOwnerId === ownerId
    )
    .sort(byNumber);
  const pastDraft = all
    .filter((s) =>
      s.request.status !== "draft" && s.request.status !== "duplicate"
    )
    .sort(byNumber);
  const actions: TriageAction[] = [];
  const cleared = new Set<string>();
  const closedInto = new Map<string, number>();
  const act = (
    { number, request: r }: Numbered,
    step: TriageAction["step"],
    rule: string,
    of?: Numbered,
  ) => {
    cleared.add(r.id);
    actions.push({
      id: r.id,
      number,
      title: r.title,
      step,
      rule,
      ...(of && { of: { id: of.request.id, number: of.number } }),
    });
    if (of) {
      closedInto.set(of.request.id, (closedInto.get(of.request.id) ?? 0) + 1);
    }
  };
  const best = (r: Request, among: Numbered[]) => {
    let found: Numbered | undefined;
    let score = 0;
    for (const o of among) {
      const s = titleSimilarity(r.title, o.request.title);
      if (s >= sameScore && s > score) [found, score] = [o, s];
    }
    return found;
  };

  for (const d of drafts) {
    const r = d.request;
    const named = r.initialDescription.match(/named (@[\w.-]+(?:\/[\w-]+)+)/)
      ?.[1];
    if (/^Recipe wanted:/.test(r.title)) {
      act(d, "withdraw", "a one-off command, not a need");
      continue;
    }
    if (named && published.has(named)) {
      act(d, "withdraw", `${named} is already published; improve it there`);
      continue;
    }
    const done = best(r, pastDraft);
    if (done) {
      if (isClosed(done.request)) {
        act(
          d,
          "withdraw",
          `repeats #${done.number}, which is ${done.request.status}`,
        );
      } else {
        act(d, "close_as_duplicate", `repeats #${done.number}`, done);
      }
      continue;
    }
    const earlier = best(
      r,
      drafts.filter((e) => byNumber(e, d) < 0 && !cleared.has(e.request.id)),
    );
    if (earlier) {
      act(d, "close_as_duplicate", `repeats draft #${earlier.number}`, earlier);
      continue;
    }
    if (
      !(r.requesters?.length) && now - Date.parse(r.updatedAt) >= ageOut
    ) {
      act(
        d,
        "withdraw",
        `untouched for ${options.ageOutDays ?? 60} days, and nobody else asked`,
      );
    }
  }

  const repeatsOf = (id: string) =>
    all.filter((s) => s.request.duplicateOf === id).length +
    (closedInto.get(id) ?? 0);
  const left = drafts
    .filter((d) => !cleared.has(d.request.id))
    .map(({ number, request: r }): ShortlistItem => {
      const asked = sessionsIn(r) + (r.requesters?.length ?? 0) +
        repeatsOf(r.id);
      return {
        id: r.id,
        number,
        title: r.title,
        asked,
        swampability: swampabilityOf(r),
        ageDays: Math.floor((now - Date.parse(r.createdAt)) / DAY),
        suggestion: asked >= 5 ? "submit" : "leave",
      };
    })
    .sort((a, b) =>
      b.asked - a.asked ||
      (b.swampability ?? 0) - (a.swampability ?? 0) ||
      b.ageDays - a.ageDays
    );
  const week = options.now.slice(0, 10);
  return {
    actions,
    shortlist: left.slice(0, options.shortlist ?? 20),
    spotChecks: [...actions]
      .sort((a, b) => hash(week + a.id) - hash(week + b.id))
      .slice(0, options.spotChecks ?? 5)
      .map((a) => a.id),
    remaining: left.length,
  };
}

/** The Friday message: the shortlist to answer, then what the agent did. */
export function triageMessage(plan: TriagePlan, applied: boolean): string {
  const n = (x: { number: number | null }) => `#${x.number ?? "?"}`;
  const lines = [
    `Capture triage: ${plan.shortlist.length} to decide, ${plan.actions.length} ${
      applied ? "cleared" : "to clear"
    } by rule, ${plan.remaining} drafts left.`,
    "",
    "Answer each with (a) submit for discussion, (b) withdraw or (c) leave:",
    ...plan.shortlist.map((s) =>
      `- ${n(s)} ${s.title}: asked ${s.asked} times, ${s.ageDays} days old${
        s.swampability === null ? "" : `, score ${s.swampability}`
      }. Suggest (${s.suggestion === "submit" ? "a" : "c"}).`
    ),
    "",
    applied ? "Cleared by Quick Agree:" : "Would clear (not applied):",
    ...plan.actions.map((a) =>
      `- ${n(a)} ${a.title}: ${
        a.step === "withdraw" ? "withdrawn" : "closed as a duplicate"
      }, ${a.rule}.${plan.spotChecks.includes(a.id) ? " Please check." : ""}`
    ),
  ];
  return lines.join("\n");
}
