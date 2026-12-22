// A batch: actions on requests run in one go from a file (request #103).
// What each action leads to, what a run records, and the two answers read
// from that record. Running one is in ../capture/batch.ts.
import { statusWords } from "./lifecycle.ts";
import { REQUEST_STATUSES, type RequestStatus } from "./model.ts";

/** The actions a batch takes, each named as the Capture method it follows. */
export const BATCH_ACTIONS = [
  "edit_specification",
  "revise_specification",
  "propose",
  "submit",
  "withdraw",
  "join_request",
  "edit_details",
  "close_as_duplicate",
  "request_changes",
] as const;
export type BatchActionName = (typeof BATCH_ACTIONS)[number];

/** The state each action leaves a request in; null for one that changes no state. */
export const BATCH_TARGETS: Record<BatchActionName, RequestStatus | null> = {
  edit_specification: null,
  revise_specification: "ready_for_agreement",
  propose: "ready_for_agreement",
  submit: "discussing",
  withdraw: "withdrawn",
  join_request: null,
  edit_details: null,
  close_as_duplicate: "duplicate",
  request_changes: "discussing",
};

export const BATCH_OUTCOMES = ["done", "skipped", "failed", "not_run"] as const;
export type BatchOutcome = (typeof BATCH_OUTCOMES)[number];

/**
 * An expected state: a status, or `unchanged` for a request whose state isn't
 * known because the person can't read it.
 */
export const EXPECTED_STATES = [...REQUEST_STATUSES, "unchanged"] as const;
export type ExpectedState = (typeof EXPECTED_STATES)[number];

/** One action of a run. id, number and title only for a request the person can read. */
export interface BatchRunAction {
  /** Its place in the file, from 1. */
  position: number;
  /** The request as the file names it. */
  request: string;
  id: string | null;
  number: number | null;
  title: string | null;
  action: BatchActionName;
  outcome: BatchOutcome;
  /** Why it was skipped or failed. */
  reason: string | null;
}

/** One request of a run, with the same care for what the person can't read. */
export interface BatchRunRequest {
  request: string;
  id: string | null;
  number: number | null;
  title: string | null;
  before: RequestStatus | null;
  expected: ExpectedState;
  /** Read back after the run; null until then, or when it isn't readable. */
  actual: RequestStatus | null;
}

export interface BatchRun {
  format: "puddleworks.dev/capture-batch-run/v1";
  /** The batch file's name, without its folder. */
  batch: string;
  ranAs: string;
  startedAt: string;
  /** Null while it runs. */
  finishedAt: string | null;
  /** The error that stopped it early, or null. */
  stopped: string | null;
  counts: { done: number; skipped: number; failed: number; notRun: number };
  actions: BatchRunAction[];
  requests: BatchRunRequest[];
}

/**
 * Where the last of `actions` that changes the state leads, whether or not it
 * could run, so one that never happened shows. With none, the state it was in.
 */
export function expectedState(
  actions: BatchActionName[],
  before: RequestStatus | null,
): ExpectedState {
  const targets = actions.map((a) => BATCH_TARGETS[a]);
  return targets.findLast((t) => t !== null) ?? before ?? "unchanged";
}

export function batchCounts(actions: BatchRunAction[]): BatchRun["counts"] {
  const count = (o: BatchOutcome) =>
    actions.filter((a) => a.outcome === o).length;
  return {
    done: count("done"),
    skipped: count("skipped"),
    failed: count("failed"),
    notRun: count("not_run"),
  };
}

export const BATCH_ANSWERS = ["run", "failures"] as const;
export type BatchAnswer = (typeof BATCH_ANSWERS)[number];

/**
 * The most lines an answer has. @puddleworks/recipes shows 20 and counts the
 * rest itself, which would be wrong for a list already cut.
 */
const MOST_LINES = 20;

/** Text on one line, with nothing in it a terminal would act on. */
const oneLine = (text: string) =>
  text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ").trim();

function when(iso: string): string {
  const at = new Date(iso);
  const part = (o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-GB", { ...o, timeZone: "UTC" }).format(at);
  return `${part({ day: "numeric", month: "long", year: "numeric" })}, ${
    part({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
  } UTC`;
}

/** "#12 Title" when the person could read it, else the reference they gave. */
function nameOf(
  r: { request: string; number: number | null; title: string | null },
): string {
  if (r.title !== null) {
    return oneLine(`${r.number === null ? "" : `#${r.number} `}${r.title}`);
  }
  const given = oneLine(r.request);
  return /^\d+$/.test(given) ? `#${given}` : given;
}

/** `head`, then as much of `list` as fits, and how many more there are. */
function withList(head: string[], list: string[]): string[] {
  const room = MOST_LINES - head.length;
  if (list.length <= room) return [...head, ...list];
  const shown = list.slice(0, room - 1);
  return [...head, ...shown, `and ${list.length - shown.length} more`];
}

const UNFINISHED =
  "It is still running, or was stopped part-way. This is how far it was when last saved.";

const stoppedWords = (run: BatchRun): string[] =>
  run.stopped === null
    ? []
    : [`It stopped on an error: ${oneLine(run.stopped)}`];

function notRunWords(run: BatchRun, a: BatchRunAction): string {
  return `${nameOf(a)}: ${a.action} not run${
    run.finishedAt === null ? " yet" : ""
  }.`;
}

/** The lines that answer "show the last capture triage run", or its failures. */
export function batchAnswer(run: BatchRun, show: BatchAnswer): string[] {
  return show === "run" ? runAnswer(run) : failuresAnswer(run);
}

function runAnswer(run: BatchRun): string[] {
  const { done, skipped, failed, notRun } = run.counts;
  const lines = [
    `Last capture triage run: ${when(run.startedAt)}, from ${
      oneLine(run.batch)
    }: ${done} done, ${skipped} skipped, ${failed} failed${
      notRun > 0
        ? `, ${notRun} not run${run.finishedAt === null ? " yet" : ""}`
        : ""
    }.`,
  ];
  lines.push(...stoppedWords(run));
  // Its final states aren't read yet, so there is nothing to compare.
  if (run.finishedAt === null) return [...lines, UNFINISHED];
  const off = run.requests.filter((r) => r.actual !== r.expected);
  if (off.length === 0) {
    return [...lines, "Every request ended in its expected state."];
  }
  return withList(
    [...lines, "Not in the expected state:"],
    off.map((r) =>
      `${nameOf(r)}: expected ${statusWords(r.expected as RequestStatus)}, ${
        r.actual !== null
          ? `is ${statusWords(r.actual)}`
          : r.id === null
          ? "but it is not readable or not found"
          : "but its state couldn't be read back"
      }`
    ),
  );
}

function failuresAnswer(run: BatchRun): string[] {
  const at = when(run.startedAt);
  const missed = run.actions.filter((a) => a.outcome !== "done");
  const early = [
    ...stoppedWords(run),
    ...(run.finishedAt === null ? [UNFINISHED] : []),
  ];
  if (missed.length === 0) {
    return [
      early.length > 0
        ? `The last capture triage run, ${at}: ${run.counts.done} done, none failed or skipped.`
        : `No action failed or was skipped in the last capture triage run, ${at} (${run.counts.done} done).`,
      ...early,
    ];
  }
  return withList(
    [
      `Failed, skipped or not run in the last capture triage run, ${at}:`,
      ...early,
    ],
    missed.map((a) => {
      if (a.outcome === "not_run") return notRunWords(run, a);
      const state = run.requests.find((r) =>
        a.id === null ? r.request === a.request : r.id === a.id
      )?.actual ?? null;
      const left = run.finishedAt === null
        ? ""
        : state !== null
        ? ` It was ${statusWords(state)} when the run ended.`
        : a.id === null
        ? " It is not readable or not found."
        : " Its state couldn't be read back.";
      return `${nameOf(a)}: ${a.action} ${a.outcome}. ${
        oneLine(a.reason ?? "")
      }${left}`;
    }),
  );
}
