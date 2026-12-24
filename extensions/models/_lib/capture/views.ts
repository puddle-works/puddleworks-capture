// The shapes the methods write and the viewer is sent, built from the
// domain's data. The method views match what the Capture API returned, so
// workflows that read them see the same fields.
import {
  allowedActions,
  type BuildResultRecord,
  currentBuild,
  exampleChecks,
  gatheredRequesters,
  latestAgreed,
  latestSpecification,
  openQuestions,
  type Person,
  registryUrl,
  releaseProblems,
  repeatsOf,
  type Request,
  roleOf,
  specificationProblems,
  type UsageRecord,
  usageTokens,
} from "../domain/index.ts";
import type { Stored } from "./ports.ts";
import { specificationEtag } from "./services.ts";
import type {
  PersonRef,
  RequestRef,
  WebBuildResult,
  WebRequest,
  WebSummary,
} from "./view_types.ts";

function nameOf(request: Request, userId: string): string {
  // Someone who has left keeps their id on the record; their name went with them.
  return request.participants.find((p) => p.userId === userId)?.name ??
    "Former participant";
}

function personRef(request: Request, userId: string): PersonRef {
  return { userId, name: nameOf(request, userId) };
}

export function toSummary({ request, number }: Stored, viewer: Person) {
  const agreed = latestAgreed(request);
  const agreement = request.agreements.findLast((a) =>
    a.specVersion === agreed?.version
  );
  return {
    id: request.id,
    number,
    title: request.title,
    status: request.status,
    agreedVersion: agreed?.version ?? null,
    agreedAt: agreement?.agreedAt ?? null,
    outcomeOwner: personRef(request, request.outcomeOwnerId),
    yourRole: roleOf(request, viewer.userId) ?? null,
    openQuestionCount: openQuestions(request).length,
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
  };
}
export type RequestSummary = ReturnType<typeof toSummary>;

export function toRequestView(stored: Stored, viewer: Person) {
  const { request } = stored;
  const spec = latestSpecification(request);
  return {
    ...toSummary(stored, viewer),
    initialDescription: request.initialDescription,
    currentProcess: request.currentProcess,
    requestedPhrase: request.requestedPhrase ?? null,
    loggedBy: request.loggedBy ?? null,
    registrySearch: request.registrySearch ?? null,
    closedReason: request.closedReason,
    // Others who asked, added with add_requester (#151); older requests have none.
    requesters: (request.requesters ?? []).map((r) => ({
      name: r.name,
      email: r.email,
      sourceRef: r.sourceRef,
      note: r.note,
      addedAt: r.addedAt,
    })),
    participants: request.participants.map((p) => ({ ...p })),
    specification: spec
      ? {
        version: spec.version,
        status: spec.status,
        updatedAt: spec.updatedAt,
      }
      : null,
    allowedActions: allowedActions(request, viewer),
    /** Pass as ifMatch to edit_specification, so an edit made against an older version is refused. */
    specificationEtag: specificationEtag(request),
  };
}
export type RequestView = ReturnType<typeof toRequestView>;

const refOf = ({ request, number }: Stored): RequestRef => ({
  id: request.id,
  number,
  title: request.title,
});

/**
 * A request for the list. `all` is every request, which the duplicates
 * pointing at this one, and the one it repeats, are found in.
 */
export function toWebSummary(stored: Stored, all: Stored[] = []): WebSummary {
  const { request, before, number } = stored;
  const target = request.duplicateOf === undefined
    ? undefined
    : all.find((s) => s.request.id === request.duplicateOf);
  const repeats = new Set(
    repeatsOf(request, all.map((s) => s.request)).map((r) => r.id),
  );
  const duplicates = all
    .filter((s) => repeats.has(s.request.id))
    .sort((a, b) => a.request.createdAt.localeCompare(b.request.createdAt))
    .map(refOf);
  return {
    id: request.id,
    number,
    title: request.title,
    status: request.status,
    outcomeOwner: personRef(request, request.outcomeOwnerId),
    participantCount: request.participants.length,
    openQuestionCount: openQuestions(request).length,
    specificationVersion: latestSpecification(request)?.version ?? null,
    imported: before !== null,
    duplicateOf: target ? refOf(target) : null,
    duplicates,
    requesters: gatheredRequesters(request, all.map((s) => s.request)).map((
      r,
    ) => ({
      name: r.name,
      sourceRef: r.sourceRef,
      note: r.note,
      addedAt: r.addedAt,
    })),
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
  };
}

function webBuildResult(
  request: Request,
  record: BuildResultRecord,
): WebBuildResult {
  return {
    ...record,
    recordedByName: nameOf(request, record.recordedBy),
    registryUrl: record.result.published && "extension" in record.result
      ? registryUrl(record.result.extension)
      : null,
    examples: exampleChecks(request, record.result),
    releaseProblems: releaseProblems(request, record),
  };
}

/**
 * Everything on the request except what the viewer has no use for:
 * idempotency keys and the legacy record. `usage` is every usage record; the
 * request's own are kept.
 */
export function toWebRequest(
  stored: Stored,
  all: Stored[] = [],
  usage: UsageRecord[] = [],
): WebRequest {
  const { request } = stored;
  const current = currentBuild(request);
  return {
    ...toWebSummary(stored, all),
    initialDescription: request.initialDescription,
    currentProcess: request.currentProcess,
    requestedPhrase: request.requestedPhrase ?? null,
    loggedBy: request.loggedBy ?? null,
    registrySearch: request.registrySearch ?? null,
    closedReason: request.closedReason,
    participants: request.participants,
    messages: request.messages,
    specifications: request.specifications.map((s) => ({
      ...s,
      createdByName: nameOf(request, s.createdBy),
      problems: specificationProblems(s.content, request.requestedPhrase),
    })),
    agreements: request.agreements.map((a) => ({
      specVersion: a.specVersion,
      agreedBy: personRef(request, a.agreedBy),
      agreedAt: a.agreedAt,
      specHash: a.specHash,
    })),
    exports: request.exports.map((e) => ({
      ...e,
      exportedByName: nameOf(request, e.exportedBy),
    })),
    build: current ? webBuildResult(request, current) : null,
    buildResults: request.buildResults.map((b) => webBuildResult(request, b)),
    transitions: request.transitions.map((t) => ({
      ...t,
      byName: nameOf(request, t.by),
    })),
    before: stored.before,
    usage: usage
      .filter((u) => u.requestId === request.id)
      .sort((a, b) => b.spentAt.localeCompare(a.spentAt))
      .map((u) => ({ ...u, tokens: usageTokens(u.models) })),
  };
}
