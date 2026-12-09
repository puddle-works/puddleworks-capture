// The steps the Capture app takes, each as one of the requests behavior's
// methods run as the person signed in to swamp serve. The app runs them
// through the @puddleworks/capture-app-step workflow, which names that person
// by the run's own login (run.initiatedBy), so nothing the app sends can say
// who acts. These are the steps the Slack app offers (SURFACE_STEPS), with
// its guards.
import {
  type DiscussionPoint,
  DomainError,
  latestSpecification,
  type Request,
} from "../domain/index.ts";
import { appBuildResultProblem } from "./build_result_input.ts";
import { BUTTON_STEPS, SURFACE_STEPS } from "./surface_steps.ts";

export const APP_STEPS = [
  "whoami",
  "raise",
  "reply",
  ...BUTTON_STEPS,
  "resolveQuestion",
  "catchUp",
] as const;
export type AppStep = (typeof APP_STEPS)[number];

/**
 * The steps a stand-in agent's turn follows, as in the Slack app, and the
 * discussion point each raises; null takes it from where the discussion is.
 * Submitting raises duplicates instead when the request may repeat another.
 */
export const STAND_IN_AFTER: Partial<Record<AppStep, DiscussionPoint | null>> =
  {
    reply: null,
    submit: "clarify",
    requestChanges: "proposal",
    editSpecification: null,
    resolveQuestion: null,
  };

/**
 * How long a claim saved without `until` holds its request: claims made
 * before each turn had its own timeout. A turn whose run died never frees
 * it, so after this another may start.
 */
export const STAND_IN_LOCK_MS = 30 * 60_000;

/**
 * How much longer than the turn's own timeout its claim lasts, so the agent
 * is stopped, and the run has finished, well before another turn may start.
 */
export const STAND_IN_LOCK_MARGIN_MS = 5 * 60_000;

/** A request's stand-in lock, as saved (stand-in-lock-<id>). */
export interface StandInLock {
  held: boolean;
  claim: string;
  since: string;
  /** When the claim lapses; absent on claims made before turns had a timeout. */
  until?: string;
}

/** When a claim made at `since`, for a turn of `turnMs`, lapses. */
export function lockUntil(since: Date, turnMs: number): string {
  return new Date(since.getTime() + turnMs + STAND_IN_LOCK_MARGIN_MS)
    .toISOString();
}

/** Whether a turn holds the request now, so no other may start. */
export function lockHeld(
  lock: Partial<StandInLock> | null,
  now: Date,
): boolean {
  if (!lock?.held || !lock.since) return false;
  const until = lock.until
    ? Date.parse(lock.until)
    : Date.parse(lock.since) + STAND_IN_LOCK_MS;
  return Number.isFinite(until) && now.getTime() < until;
}

/**
 * How far the Capture app has followed a request, as the Slack app's thread
 * record does (stand-in-seen-<id>): its status and how many router tests
 * it had when last looked at.
 */
export interface StandInSeen {
  status: string;
  routerTests: number;
}

/**
 * What changed on a request since `seen` that a stand-in answers, as the
 * Slack app's sync finds it: a new router test that didn't answer every
 * phrase, or else the request moving to waiting for agreement on a revision
 * of an agreed spec. Null for a first look, which only notes where the
 * request is, and when nothing such changed.
 */
export function changedSince(
  seen: StandInSeen | null,
  request: Request,
): DiscussionPoint | null {
  if (!seen) return null;
  const tests = request.routerTests ?? [];
  if (
    tests.slice(seen.routerTests).some((t) =>
      t.results.some((r) => r.outcome === "not-answered")
    )
  ) {
    return "router_test";
  }
  if (
    request.status !== seen.status && seen.status !== "draft" &&
    request.status === "ready_for_agreement" &&
    latestSpecification(request)?.changeSummary &&
    request.agreements.length > 0
  ) {
    return "revision";
  }
  return null;
}

/** What the app sends with a step; a workflow passes "" for what it leaves out. */
export interface AppStepInput {
  step: AppStep;
  id: string;
  version: number;
  note: string;
  reason: string;
  body: string;
  questionId: string;
  result: string;
  specification: string;
  title: string;
  description: string;
  currentProcess: string;
  phrase: string;
  idempotencyKey: string;
  /** recordRouterTest and recordAcceptanceTest: the version tried. */
  testVersion: string;
  /** recordRouterTest and recordAcceptanceTest: the results, as JSON text. */
  results: string;
}

const refuse = (message: string): never => {
  throw new DomainError("invalid_input", message);
};

/** The method a step runs, and its inputs, acting as `as`. */
export function appStepCall(
  input: AppStepInput,
  as: string,
): { method: string; args: Record<string, unknown> } {
  const { step } = input;
  if (step === "whoami" || step === "catchUp") {
    refuse(`${step} runs no method.`);
  }
  if (step === "raise") {
    return {
      method: "create_request",
      args: {
        as,
        title: input.title,
        description: input.description,
        currentProcess: input.currentProcess,
        phrase: input.phrase,
        // Each form sends its own key, so a retried step logs one request.
        ...(input.idempotencyKey && { idempotencyKey: input.idempotencyKey }),
      },
    };
  }
  if (!input.id) refuse("Say which request: its number or id.");
  const on = { as, id: input.id };
  switch (step) {
    case "reply":
      return {
        method: "post_message",
        args: { ...on, kind: "comment", body: input.body },
      };
    case "agree":
      // The version on screen, so a page left open can't agree to a newer one.
      if (!(input.version >= 1)) {
        refuse("Say which version you agree to, as shown on the request.");
      }
      return { method: "agree", args: { ...on, version: input.version } };
    case "requestChanges":
      return {
        method: "request_changes",
        args: { ...on, note: input.note },
      };
    case "withdraw":
      return { method: "withdraw", args: { ...on, reason: input.reason } };
    case "editSpecification":
      return {
        method: "edit_specification",
        args: { ...on, specification: input.specification },
      };
    case "recordBuildResult": {
      const problem = appBuildResultProblem(input.result, input.id);
      if (problem) refuse(problem);
      // record_build_result finds the request from the result itself.
      return {
        method: "record_build_result",
        args: { as, result: input.result.trim() },
      };
    }
    case "recordRouterTest":
    case "recordAcceptanceTest":
      return {
        method: SURFACE_STEPS[step].method,
        args: { ...on, version: input.testVersion, results: input.results },
      };
    case "resolveQuestion":
      if (!input.questionId) refuse("Say which question is answered.");
      return {
        method: "resolve_question",
        args: { ...on, questionId: input.questionId },
      };
  }
  // A button that takes the step at once needs only the request.
  const listed = SURFACE_STEPS[step as keyof typeof SURFACE_STEPS];
  if (listed?.offer === "button" && !listed.inputs) {
    return { method: listed.method, args: on };
  }
  return refuse(`${step} isn't a step the app takes.`);
}
