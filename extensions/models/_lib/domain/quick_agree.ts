// Quick Agree: an agent the outcome owner names (a person in the people list
// with actsFor set to the owner's email) takes the owner's steps for them,
// within limits the owner sets on the behavior. Each step is recorded as the
// agent's, for the owner, with the rule it used, so the owner can check it,
// and a withdrawal it made can be reopened.
import { DomainError } from "./errors.ts";
import { statusWords } from "./lifecycle.ts";
import type { Person, Request, RISKS } from "./model.ts";
import { roleOf } from "./permissions.ts";
import { agree, latestSpecification } from "./specification.ts";
import { closeAsDuplicate, submit, withdraw } from "./request.ts";

/**
 * How far Quick Agree may go: the highest risk it agrees, how many a week,
 * and how many agreed requests may wait to be built before it pauses.
 */
export interface QuickAgreeLimits {
  maxRisk: "off" | Exclude<(typeof RISKS)[number], "high">;
  perWeek: number;
  pauseAt: number;
}

/** What Quick Agree's limits are checked against. */
export interface QuickAgreeCounts {
  /** How many it agreed in the last 7 days. */
  agreedThisWeek: number;
  /** How many requests are agreed and waiting to be built. */
  waiting: number;
}

/** The prefix a step taken by Quick Agree puts before its rule. */
export const QUICK_AGREE = "Quick Agree";

/** Refuses unless `agent` acts for `owner`, and `owner` owns the request. */
function requireActsFor(request: Request, agent: Person, owner: Person) {
  if (agent.standIn) {
    throw new DomainError(
      "not_allowed",
      `${agent.name} is a stand-in agent, so it can't act for anyone.`,
    );
  }
  if (owner.userId !== request.outcomeOwnerId) {
    throw new DomainError(
      "invalid_input",
      `${owner.name} isn't the outcome owner of this request.`,
    );
  }
  if (!agent.actsFor || agent.actsFor !== owner.email) {
    throw new DomainError(
      "not_allowed",
      `${agent.name} doesn't act for ${owner.name}. Set actsFor=${owner.email} on them with update_person first.`,
    );
  }
}

/**
 * Takes one of the owner's steps (`step`, run as the owner) for them, and
 * records it as the agent's: by the agent, for the owner, noting the rule.
 */
export function onBehalf(
  request: Request,
  agent: Person,
  owner: Person,
  rule: string,
  step: (request: Request, owner: Person) => Request,
): Request {
  requireActsFor(request, agent, owner);
  const why = rule.trim();
  if (!why) {
    throw new DomainError(
      "invalid_input",
      "Say which rule this step follows (rule), so the owner can check it.",
    );
  }
  const next = step(request, owner);
  const last = next.transitions.at(-1)!;
  const note = `${QUICK_AGREE}: ${why}`.slice(0, 2_000);
  return {
    ...next,
    ...(next.status === "withdrawn" && { closedReason: note }),
    transitions: [...next.transitions.slice(0, -1), {
      ...last,
      by: agent.userId,
      note,
      onBehalf: { of: owner.userId, agentName: agent.name },
    }],
  };
}

const RISK_ORDER = { low: 1, medium: 2, high: 3 } as const;

/**
 * Why Quick Agree may not agree this request now, or [] when it may: within
 * the limits, the spec says its risk, and a reviewer other than `agent`
 * passed the version after it was proposed.
 */
export function quickAgreeProblems(
  request: Request,
  agent: Person,
  limits: QuickAgreeLimits,
  { agreedThisWeek, waiting }: QuickAgreeCounts,
): string[] {
  if (limits.maxRisk === "off" || limits.perWeek < 1) {
    return ["Quick Agree is off: set quickAgreeMaxRisk and quickAgreePerWeek."];
  }
  const problems: string[] = [];
  if (agreedThisWeek >= limits.perWeek) {
    problems.push(
      `Quick Agree has agreed ${agreedThisWeek} in the last 7 days, its limit of ${limits.perWeek}.`,
    );
  }
  if (waiting >= limits.pauseAt) {
    problems.push(
      `Quick Agree is paused: ${waiting} agreed requests are waiting to be built, and it pauses at ${limits.pauseAt}.`,
    );
  }
  const spec = latestSpecification(request);
  const risk = spec?.content.risk;
  if (!risk) {
    problems.push("The spec doesn't say how risky it is.");
  } else if (RISK_ORDER[risk] > RISK_ORDER[limits.maxRisk]) {
    problems.push(
      `The spec is ${risk} risk; Quick Agree agrees up to ${limits.maxRisk}.`,
    );
  }
  // recordReview posts its verdict as a decision in these words. Only a
  // reviewer other than the agent counts, and only once the version was up
  // for agreement, so neither the agent nor an early message can pass it.
  const proposedAt =
    request.transitions.findLast((t) => t.action === "propose")?.at ??
      spec?.updatedAt ?? "";
  const passed = spec && request.messages.some((m) =>
    m.kind === "decision" &&
    m.authorId !== agent.userId &&
    m.createdAt >= proposedAt &&
    roleOf(request, m.authorId) === "reviewer" &&
    (m.body.startsWith(`Review of version ${spec.version}: ready.`) ||
      m.body.startsWith(`Review of version ${spec.version}: minor revision.`))
  );
  if (!passed) {
    problems.push(
      "No reviewer has passed the version up for agreement (ready or minor revision).",
    );
  }
  return problems;
}

/** Agrees for the owner, within the limits; see quickAgreeProblems. */
export function quickAgree(
  request: Request,
  agent: Person,
  owner: Person,
  agreement: { version: number; specHash: string },
  limits: QuickAgreeLimits,
  counts: QuickAgreeCounts,
  rule: string,
  at: string,
): Request {
  requireActsFor(request, agent, owner);
  if (request.status === "ready_for_agreement") {
    const problems = quickAgreeProblems(request, agent, limits, counts);
    if (problems.length > 0) {
      throw new DomainError("not_allowed", problems.join(" "));
    }
  }
  return onBehalf(
    request,
    agent,
    owner,
    rule,
    (r, o) => agree(r, o, agreement, at),
  );
}

/** Submits a draft for the owner, so discussion can start. */
export function quickSubmit(
  request: Request,
  agent: Person,
  owner: Person,
  rule: string,
  at: string,
): Request {
  return onBehalf(request, agent, owner, rule, (r, o) => submit(r, o, at));
}

/** Withdraws a request for the owner; reopen undoes it. */
export function quickWithdraw(
  request: Request,
  agent: Person,
  owner: Person,
  rule: string,
  at: string,
): Request {
  return onBehalf(
    request,
    agent,
    owner,
    rule,
    (r, o) => withdraw(r, o, `${QUICK_AGREE}: ${rule}`, at),
  );
}

/**
 * Closes a request for the owner as a repeat of `of`, which counts it as
 * asked again; reopen undoes it.
 */
export function quickCloseAsDuplicate(
  request: Request,
  of: Request,
  agent: Person,
  owner: Person,
  rule: string,
  at: string,
): Request {
  return onBehalf(
    request,
    agent,
    owner,
    rule,
    (r, o) => closeAsDuplicate(r, of, o, at),
  );
}

/**
 * Undoes a withdrawal or a duplicate closing Quick Agree made, back to the
 * step the request was at. Its outcome owner, or the agent acting for them,
 * can. A request someone closed themselves stays closed.
 */
export function reopen(
  request: Request,
  actor: Person,
  at: string,
): Request {
  const last = request.transitions.at(-1);
  const closed = request.status === "withdrawn" ||
    request.status === "duplicate";
  if (!closed || last?.to !== request.status || !last.onBehalf) {
    throw new DomainError(
      "invalid_state",
      `Only a request Quick Agree withdrew or closed as a duplicate can be reopened; this one is ${
        statusWords(request.status)
      }${closed ? " by a person" : ""}.`,
    );
  }
  const owner = actor.userId === request.outcomeOwnerId;
  // The agent only while it still acts for the owner, and isn't a stand-in:
  // taking actsFor away also takes away its undo.
  const ownerEmail = request.participants.find((p) =>
    p.userId === request.outcomeOwnerId
  )?.email;
  const agent = actor.userId === last.by && !actor.standIn &&
    actor.actsFor !== undefined && actor.actsFor === ownerEmail;
  if (!owner && !agent) {
    throw new DomainError(
      "not_allowed",
      "Only the outcome owner, or the agent that withdrew it, can reopen it.",
    );
  }
  const { duplicateOf: _repeats, ...rest } = request;
  return {
    ...rest,
    status: last.from,
    updatedAt: at,
    closedReason: null,
    transitions: [...request.transitions, {
      from: request.status,
      to: last.from,
      action: "reopen",
      by: actor.userId,
      at,
      note: null,
    }],
  };
}
