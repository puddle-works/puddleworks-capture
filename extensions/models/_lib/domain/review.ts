// An independent review of the frozen specification: an agent that never saw
// the discussion reads the version up for agreement and says what's missing,
// vague or untestable. Its findings become questions, so agreement waits for
// them.
import { z } from "npm:zod@4.6.7";
import { postMessage } from "./discussion.ts";
import { DomainError } from "./errors.ts";
import { statusWords } from "./lifecycle.ts";
import type { Person, Request } from "./model.ts";
import { refuseStandIn, roleOf } from "./permissions.ts";
import { latestSpecification, requestChanges } from "./specification.ts";

export const REVIEW_VERDICTS = [
  "ready",
  "minor_revision",
  "major_revision",
  "not_safe",
] as const;
export type ReviewVerdict = (typeof REVIEW_VERDICTS)[number];

/** Verdicts that send the specification back for changes. */
const SENDS_BACK: readonly ReviewVerdict[] = ["major_revision", "not_safe"];

export const ReviewSchema = z.object({
  verdict: z.enum(REVIEW_VERDICTS),
  summary: z.string().trim().max(2_000).default(""),
  findings: z
    .array(z.object({
      id: z.string().trim().min(1).max(40),
      text: z.string().trim().min(1).max(10_000),
    }))
    .max(100)
    .refine(
      (fs) => new Set(fs.map((f) => f.id)).size === fs.length,
      "Each finding needs its own id.",
    ),
});
export type Review = z.input<typeof ReviewSchema>;

/** The specification up for agreement, when the person acting may review it. */
function underReview(request: Request, actor: Person) {
  refuseStandIn(actor, "review the specification");
  if (roleOf(request, actor.userId) !== "reviewer") {
    throw new DomainError(
      "not_allowed",
      "Only a reviewer on this request can review it. Add the reviewer with add_person, then the outcome owner or a builder can invite them with invite and role=reviewer. The outcome owner and the builders can't review it themselves.",
    );
  }
  if (request.status !== "ready_for_agreement") {
    throw new DomainError(
      "invalid_state",
      `Can't review a request that is ${
        statusWords(request.status)
      }; it must be ready for agreement.`,
    );
  }
  return latestSpecification(request)!;
}

/**
 * Posts each finding as a question and the verdict as a decision. A major
 * revision, or a spec that isn't safe to build, also asks for changes.
 * `version`, when given, is the one reviewed, so a review of an older version
 * is refused.
 */
export function recordReview(
  request: Request,
  actor: Person,
  review: Review,
  { newId, version }: { newId: () => string; version?: number },
  at: string,
): Request {
  const spec = underReview(request, actor);
  if (version !== undefined && version !== spec.version) {
    throw new DomainError(
      "invalid_state",
      `Version ${version} isn't the one up for agreement; version ${spec.version} is.`,
    );
  }
  const parsed = ReviewSchema.safeParse(review);
  if (!parsed.success) {
    throw new DomainError(
      "invalid_input",
      `That isn't a review: ${
        parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`)
          .join(" ")
      }`,
    );
  }
  const { verdict, summary, findings } = parsed.data;
  let next = request;
  for (const { id, text } of findings) {
    next = postMessage(next, actor, {
      id: newId(),
      kind: "question",
      body: `${id}: ${text}`,
    }, at);
  }
  const said = `Review of version ${spec.version}: ${
    verdict.replaceAll("_", " ")
  }. ${summary || (findings.length === 0 ? "No findings." : "")}`.trim();
  next = postMessage(next, actor, {
    id: newId(),
    kind: "decision",
    body: said,
  }, at);
  return SENDS_BACK.includes(verdict)
    ? requestChanges(next, actor, said, at)
    : next;
}

/**
 * Whether a whenEmpty reads as a description of the answer, such as "Says
 * there is nothing to clean up.", rather than the words shown. A hint for
 * the reviewer only: the release rule compares the words exactly.
 */
export function describesAnswer(whenEmpty: string): boolean {
  return /^\s*(says|shows|tells|reports|explains|lists|returns|answers|replies|displays|states|lets|informs|mentions|outputs)\b/i
    .test(whenEmpty) || /\bsaying\b/i.test(whenEmpty);
}

const bullets = (items: string[]) =>
  items.length === 0 ? "(none)" : items.map((s) => `- ${s}`).join("\n");

// The review criteria follow the work-item lens of @atalanta/sdlc-review-lenses
// (MIT, Copyright (c) 2026 Atalanta), rewritten for outcome-spec fields.
/** What the reviewer is asked: the frozen specification, and how to answer. */
export function reviewPrompt(request: Request): string {
  const spec = latestSpecification(request)!;
  const c = spec.content;
  return `You are reviewing an outcome specification before anyone agrees to it or builds from it. You have not seen the discussion that produced it; judge only what is written here.

Do not design the solution. Do not write a plan. Review only.

A good outcome specification says what is wanted, why, what done looks like and what must be respected. It does not say how to build it: no data shapes, algorithms, screens laid out field by field, libraries or file names, unless the requester truly needs one of those.

Extensions to start from are listed apart from the rest: they are a hint for the builder, not a requirement, so don't flag them. Anywhere else, an extension, package, library or SDK to build on or with, or a name for what will be built, is how to build it: flag it, and say to move it to the extensions to start from. That holds except in a constraint that says why the requester must have it, such as "Must use @x/y because the platform team only supports it".

Check:
1. Altitude: does it say what, why and done, then stop? Flag design decisions that belong to the builder, and gaps where the builder would have to invent the requirement.
2. Consistency: do the problem, outcome, scope, constraints and criteria agree with each other, using the same words for the same things?
3. Scope: is it one coherent, small piece of work? Is what's out said where it matters? Flag phrases with no edge, such as "make it robust", "support X generally" or "improve handling".
4. Decisions: is every decision only the requester can make present (what users see, what an edge case does, what must not change)?
5. Acceptance criteria: can each one be checked by someone who wasn't there, giving a yes or no? Prefer "given X, Y happens" to "works well".
6. One reading: would ten builders understand the same outcome? Flag anything that could reasonably mean two different things.
7. Assumptions: are they stated, and would a wrong one change what is built?
8. Recipe: could someone who wasn't there tell, for each example phrase, whether an answer matches what the example says it shows? Does the recipe say what to answer when there is nothing to show? That answer (whenEmpty) is the words the recipe shows, written exactly as they will appear: the published recipe must show them word for word, or the request is never released. Flag a whenEmpty that describes the answer, such as "Says there is nothing to clean up.", and give the words to show instead, such as "Nothing to clean up."
9. Reads or writes: does it say whether the outcome only reads or also changes things? If it changes things, is each change named, and does anything in the spec change something it doesn't name?

Answer with one JSON object and nothing else:

{
  "verdict": "ready | minor_revision | major_revision | not_safe",
  "summary": "One sentence: your main judgement.",
  "findings": [
    { "id": "F1", "text": "What is missing, vague or untestable, which part of the spec it is in, and the smallest change that would fix it." }
  ]
}

- ready: a builder could start with no questions and would not have to invent a requirement. If in doubt, it isn't ready.
- minor_revision: small gaps that questions to the requester can settle.
- major_revision: the specification must be rewritten before it can be agreed.
- not_safe: building from it as written would build the wrong thing, or cause harm.

Number findings F1, F2 and so on. Each finding becomes a question the requester must answer before agreeing, so make each one a single, answerable point. Use an empty list when there is nothing to raise.

The specification

Request: ${request.title}
Specification version ${spec.version}

Problem statement:
${c.problemStatement}

Desired outcome:
${c.desiredOutcome}

In scope:
${bullets(c.scope.in)}

Out of scope:
${bullets(c.scope.out)}

Constraints:
${bullets(c.constraints)}

Assumptions:
${bullets(c.assumptions)}

Acceptance criteria:
${bullets(c.acceptanceCriteria.map((a) => `${a.id}: ${a.text}`))}

Recipe examples (phrase → answer):
${bullets((c.recipe?.examples ?? []).map((e) => `${e.phrase} → ${e.answer}`))}

When there is nothing to show:
${c.recipe?.whenEmpty || "Not said."}${
    c.recipe?.whenEmpty && describesAnswer(c.recipe.whenEmpty)
      ? `\n\nCapture notes that whenEmpty, "${c.recipe.whenEmpty}", reads as a description of the answer, not the words shown. Raise it unless you are sure it is the exact text.`
      : ""
  }

Extensions to start from (a hint for the builder, not a requirement):
${bullets(c.recipe?.candidateExtensions ?? [])}

Reads or writes:
${
    !c.effects
      ? "Not said."
      : c.effects.kind === "read"
      ? "Only reads."
      : `Changes things:\n${bullets(c.effects.changes)}`
  }

Risk and size:
${c.risk && c.complexity ? `${c.risk} risk, ${c.complexity}` : "Not said."}
${
    c.security || c.approvers || c.environment !== undefined ||
      c.operationalExpectations
      ? `
Security:
${bullets(c.security ?? [])}

Approvers:
${bullets(c.approvers ?? [])}

Environment:
${c.environment || "Not said."}

Operational expectations:
${bullets(c.operationalExpectations ?? [])}
`
      : ""
  }`;
}

/** Throws unless the person acting may review the request now; gives the version under review. */
export function reviewVersion(request: Request, actor: Person): number {
  return underReview(request, actor).version;
}
