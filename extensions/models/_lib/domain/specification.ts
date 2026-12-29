import { openQuestions } from "./discussion.ts";
import { DomainError } from "./errors.ts";
import { applyTransition, checkTransition, statusWords } from "./lifecycle.ts";
import {
  type ExportFormat,
  type Person,
  type Request,
  type RequestStatus,
  type SpecificationContent,
  SpecificationContentSchema,
  type SpecificationVersion,
} from "./model.ts";
import { requirePermission } from "./permissions.ts";
import { defineProblems, isLight } from "./define.ts";
import { recipeProblems, requirePhraseKept } from "./recipe.ts";

/**
 * What stops a draft being proposed, in plain words. Empty means ready.
 * `requestedPhrase` is the request's, which the recipe must keep.
 */
export function specificationProblems(
  content: SpecificationContent,
  requestedPhrase?: string,
): string[] {
  const problems: string[] = [];
  // A low-risk, small request needs only its criteria and effects agreed.
  if (!isLight(content)) {
    if (!content.problemStatement.trim()) {
      problems.push("Problem statement is empty.");
    }
    if (!content.desiredOutcome.trim()) {
      problems.push("Desired outcome is empty.");
    }
    if (!content.scope.in.some((s) => s.trim())) {
      problems.push("Nothing is in scope.");
    }
  }
  if (content.acceptanceCriteria.length === 0) {
    problems.push("There are no acceptance criteria.");
  }
  const seen = new Set<string>();
  for (const { id } of content.acceptanceCriteria) {
    if (seen.has(id)) {
      problems.push(`Acceptance criterion ${id} appears more than once.`);
    }
    seen.add(id);
  }
  for (const { id, text } of content.acceptanceCriteria) {
    if (!text.trim()) problems.push(`Acceptance criterion ${id} has no text.`);
  }
  return [
    ...problems,
    ...defineProblems(content),
    ...recipeProblems(content, requestedPhrase),
  ];
}

/** Agreeing, or proposing, waits until every question has an answer. */
export function requireNoOpenQuestions(request: Request): void {
  const open = openQuestions(request);
  if (open.length > 0) {
    throw new DomainError(
      "invalid_state",
      `Resolve the ${
        open.length === 1 ? "open question" : `${open.length} open questions`
      } first.`,
    );
  }
}

export function latestSpecification(
  request: Request,
): SpecificationVersion | undefined {
  return request.specifications.at(-1);
}

/** The statuses with an agreed version standing, to export or build from. */
export const BUILT_FROM_AGREED: readonly RequestStatus[] = [
  "agreed",
  "building",
  "released",
];

export function latestAgreed(
  request: Request,
): SpecificationVersion | undefined {
  return request.specifications.findLast((s) => s.status === "agreed");
}

function replaceLatest(
  request: Request,
  spec: SpecificationVersion,
): SpecificationVersion[] {
  return [...request.specifications.slice(0, -1), spec];
}

/** The optional parts of a spec an edit that leaves them out keeps. */
const KEPT_WHEN_LEFT_OUT = [
  "kind",
  "recipe",
  "effects",
  "change",
  "risk",
  "complexity",
  "security",
  "approvers",
  "environment",
  "operationalExpectations",
] as const satisfies readonly (keyof SpecificationContent)[];

/**
 * Saves the draft: edits the latest draft version, or starts the next one.
 * Content with no kind, recipe, effects, change, risk, size or what higher
 * risk needs keeps the one the latest version has.
 */
export function editSpecification(
  request: Request,
  actor: Person,
  content: SpecificationContent,
  basedOnMessageIds: string[],
  at: string,
): Request {
  requirePermission(request, actor, "editSpecification");
  if (request.status !== "draft" && request.status !== "discussing") {
    throw new DomainError(
      "invalid_state",
      "The specification can only be edited while the request is a draft or being discussed.",
    );
  }
  const parsed = SpecificationContentSchema.safeParse(content);
  if (!parsed.success) {
    throw new DomainError(
      "invalid_input",
      parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(
        " ",
      ),
    );
  }
  const latest = latestSpecification(request);
  // Optional parts an edit leaves out keep the ones the latest version has,
  // so a form that doesn't show them, such as Slack's, doesn't drop them.
  const kept = Object.fromEntries(
    KEPT_WHEN_LEFT_OUT.flatMap((key) => {
      const value = parsed.data[key] ?? latest?.content[key];
      return value === undefined ? [] : [[key, value]];
    }),
  );
  const edited: SpecificationContent = { ...parsed.data, ...kept };
  requirePhraseKept(edited, request.requestedPhrase);
  if (latest?.status === "draft") {
    return {
      ...request,
      updatedAt: at,
      specifications: replaceLatest(request, {
        ...latest,
        content: edited,
        basedOnMessageIds,
        updatedAt: at,
      }),
    };
  }
  const next: SpecificationVersion = {
    version: (latest?.version ?? 0) + 1,
    status: "draft",
    content: edited,
    basedOnMessageIds,
    createdBy: actor.userId,
    createdAt: at,
    updatedAt: at,
  };
  return {
    ...request,
    updatedAt: at,
    specifications: [...request.specifications, next],
  };
}

/** `note`, when given, says why in the history. */
export function propose(
  request: Request,
  actor: Person,
  at: string,
  note: string | null = null,
): Request {
  checkTransition(request, actor, "propose");
  const latest = latestSpecification(request);
  if (latest?.status !== "draft") {
    throw new DomainError(
      "invalid_state",
      "There is no draft specification to propose.",
    );
  }
  const problems = specificationProblems(
    latest.content,
    request.requestedPhrase,
  );
  if (problems.length > 0) {
    throw new DomainError(
      "invalid_state",
      `The specification isn't ready: ${problems.join(" ")}`,
    );
  }
  requireNoOpenQuestions(request);
  const moved = applyTransition(request, actor, "propose", at, note);
  return {
    ...moved,
    specifications: replaceLatest(request, {
      ...latest,
      status: "proposed",
      updatedAt: at,
    }),
  };
}

export function requestChanges(
  request: Request,
  actor: Person,
  note: string,
  at: string,
): Request {
  checkTransition(request, actor, "requestChanges");
  const latest = latestSpecification(request)!;
  const moved = applyTransition(
    request,
    actor,
    "requestChanges",
    at,
    note.trim() || null,
  );
  return {
    ...moved,
    specifications: replaceLatest(request, {
      ...latest,
      status: "changes_requested",
      updatedAt: at,
    }),
  };
}

/**
 * The outcome owner agrees to the proposed version. `version` is the one they
 * were shown, so a stale screen can't agree to something else.
 */
export function agree(
  request: Request,
  actor: Person,
  { version, specHash }: { version: number; specHash: string },
  at: string,
): Request {
  checkTransition(request, actor, "agree");
  const proposed = latestSpecification(request)!;
  if (proposed.version !== version) {
    throw new DomainError(
      "invalid_state",
      `Version ${version} isn't the one up for agreement; version ${proposed.version} is.`,
    );
  }
  if (!specHash) {
    throw new DomainError(
      "invalid_input",
      "The specification hash is missing.",
    );
  }
  requireNoOpenQuestions(request);
  const moved = applyTransition(request, actor, "agree", at);
  return {
    ...moved,
    specifications: request.specifications.map((s) => {
      if (s.version === version) {
        return { ...s, status: "agreed", updatedAt: at };
      }
      if (s.status === "agreed") {
        return { ...s, status: "superseded", updatedAt: at };
      }
      return s;
    }),
    agreements: [...request.agreements, {
      specVersion: version,
      agreedBy: actor.userId,
      agreedAt: at,
      specHash,
    }],
  };
}

export function recordExport(
  request: Request,
  actor: Person,
  format: ExportFormat,
  at: string,
): Request {
  requirePermission(request, actor, "export");
  if (!BUILT_FROM_AGREED.includes(request.status)) {
    throw new DomainError(
      "invalid_state",
      `Can't export a request that is ${
        statusWords(request.status)
      }; it must be agreed, building or released.`,
    );
  }
  const agreed = latestAgreed(request)!;
  return {
    ...request,
    updatedAt: at,
    exports: [...request.exports, {
      specVersion: agreed.version,
      format,
      exportedBy: actor.userId,
      exportedAt: at,
    }],
  };
}

/** Opens a new draft from the agreed version. The old agreement stands until a new one replaces it. */
export function revise(request: Request, actor: Person, at: string): Request {
  checkTransition(request, actor, "revise");
  const agreed = latestAgreed(request)!;
  const next: SpecificationVersion = {
    version: latestSpecification(request)!.version + 1,
    status: "draft",
    content: structuredClone(agreed.content),
    basedOnMessageIds: [],
    createdBy: actor.userId,
    createdAt: at,
    updatedAt: at,
  };
  return {
    ...applyTransition(request, actor, "revise", at),
    specifications: [...request.specifications, next],
  };
}

/**
 * A revised spec, with why it changed, proposed in one step: revises an
 * agreed, building or released request, saves the content as the next
 * version with `reason` as its changeSummary, and proposes it.
 * `basedOnVersion` is the version the change starts from; it is refused if a
 * newer one exists. Anything refused leaves the request as it was.
 */
export function reviseSpecification(
  request: Request,
  actor: Person,
  { content, reason, basedOnVersion }: {
    content: SpecificationContent;
    reason: string;
    basedOnVersion: number;
  },
  at: string,
): Request {
  const why = reason.trim();
  if (!why) {
    throw new DomainError(
      "invalid_input",
      "Say why the specification changed, so the outcome owner knows what they are agreeing to.",
    );
  }
  requirePermission(request, actor, "editSpecification");
  const latest = latestSpecification(request);
  if (!latest) {
    throw new DomainError(
      "invalid_state",
      "There is no specification yet to revise.",
    );
  }
  if (basedOnVersion !== latest.version) {
    throw new DomainError(
      "invalid_state",
      basedOnVersion < latest.version
        ? `You started from version ${basedOnVersion}, but version ${latest.version} is newer. Read it again, then make your change to it.`
        : `There is no version ${basedOnVersion}; the latest is version ${latest.version}.`,
    );
  }
  const reopened = BUILT_FROM_AGREED.includes(request.status)
    ? revise(request, actor, at)
    : request;
  const edited = editSpecification(reopened, actor, content, [], at);
  const saved = latestSpecification(edited)!;
  const summarised = {
    ...edited,
    specifications: replaceLatest(edited, { ...saved, changeSummary: why }),
  };
  return propose(summarised, actor, at, why);
}
