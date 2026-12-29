import { DomainError } from "./errors.ts";
import {
  applyTransition,
  checkTransition,
  isClosed,
  statusWords,
} from "./lifecycle.ts";
import {
  type LoggedBy,
  type NewRequest,
  NewRequestSchema,
  type Person,
  type Request,
  type RequestStatus,
  type Role,
  type SpecKind,
} from "./model.ts";
import {
  participantOf,
  refuseStandIn,
  requirePermission,
} from "./permissions.ts";
import { appStartingSpec, startingSpec } from "./recipe.ts";

/**
 * A draft owned by `owner`. A phrase, or the extensions a router found,
 * start the draft spec's recipe; the phrase becomes the requested phrase.
 * `change`, saying whether it builds new or updates one, starts it too.
 * `loggedBy` is who logged it for the owner, when that was someone else.
 * With `newSpecKind` app, a request raised without a phrase starts with an
 * app spec, so it is proposed on acceptance criteria and needs no recipe.
 */
export function createRequest(
  input: NewRequest,
  owner: Person,
  at: string,
  loggedBy?: LoggedBy,
  newSpecKind: SpecKind = "recipe",
): Request {
  refuseStandIn(owner, "own a request");
  const parsed = NewRequestSchema.safeParse(input);
  if (!parsed.success) {
    throw new DomainError(
      "invalid_input",
      parsed.error.issues.map((i) => i.message).join(" "),
    );
  }
  const { phrase, candidateExtensions, change, ...fields } = parsed.data;
  const requestedPhrase = phrase || undefined;
  // A phrase is answered by a recipe, so a request raised with one starts as
  // a recipe whatever kind new specs start as.
  const app = newSpecKind === "app" && requestedPhrase === undefined;
  const starts = app || requestedPhrase !== undefined ||
    candidateExtensions.length > 0 || change !== undefined;
  const content = app
    ? appStartingSpec(candidateExtensions)
    : startingSpec(requestedPhrase, candidateExtensions);
  return {
    ...fields,
    ...(requestedPhrase !== undefined && { requestedPhrase }),
    outcomeOwnerId: owner.userId,
    ...(loggedBy && loggedBy.userId !== owner.userId && { loggedBy }),
    status: "draft",
    closedReason: null,
    participants: [
      {
        userId: owner.userId,
        name: owner.name,
        email: owner.email,
        role: "outcome_owner",
        invitedBy: null,
        joinedAt: at,
      },
    ],
    messages: [],
    specifications: starts
      ? [{
        version: 1,
        status: "draft",
        content: change ? { ...content, change } : content,
        basedOnMessageIds: [],
        createdBy: owner.userId,
        createdAt: at,
        updatedAt: at,
      }]
      : [],
    agreements: [],
    exports: [],
    buildResults: [],
    transitions: [],
    createdAt: at,
    updatedAt: at,
  };
}

/** Fields left out (or undefined) stay as they are. */
export interface RequestDetails {
  title?: string | undefined;
  initialDescription?: string | undefined;
  currentProcess?: string | undefined;
}

const DetailsSchema = NewRequestSchema.pick({
  title: true,
  initialDescription: true,
  currentProcess: true,
}).partial();

/** While the details can change: the same states as the specification. */
const DETAILS_EDITABLE: readonly Request["status"][] = ["draft", "discussing"];

export function canEditDetails(request: Request): boolean {
  return DETAILS_EDITABLE.includes(request.status);
}

/**
 * The outcome owner changes the title, description or current process while
 * the request is a draft or being discussed. Once submitted, each change is
 * recorded in the history, saying what changed.
 */
export function editDetails(
  request: Request,
  actor: Person,
  details: RequestDetails,
  at: string,
): Request {
  if (!participantOf(request, actor.userId)) {
    throw new DomainError("not_allowed", "You aren't part of this request.");
  }
  if (actor.userId !== request.outcomeOwnerId) {
    throw new DomainError(
      "not_allowed",
      "Only the outcome owner can change the request's details.",
    );
  }
  if (!canEditDetails(request)) {
    throw new DomainError(
      "invalid_state",
      "The details can only be changed while the request is a draft or being discussed.",
    );
  }
  const parsed = DetailsSchema.safeParse(details);
  if (!parsed.success) {
    throw new DomainError(
      "invalid_input",
      parsed.error.issues.map((i) => i.message).join(" "),
    );
  }
  // Only the fields given: the schema's defaults would blank the others.
  const changes = Object.fromEntries(
    Object.entries(parsed.data).filter(([k]) =>
      details[k as keyof RequestDetails] !== undefined
    ),
  );
  const changed = { ...request, ...changes, updatedAt: at };
  const note = detailsNote(request, changed);
  if (request.status === "draft" || note === null) return changed;
  return {
    ...changed,
    transitions: [...request.transitions, {
      from: request.status,
      to: request.status,
      action: "editDetails",
      by: actor.userId,
      at,
      note,
    }],
  };
}

/** What changed between two versions of the details, or null for nothing. */
function detailsNote(before: Request, after: Request): string | null {
  const notes = [
    before.title !== after.title && `Title was "${before.title}".`,
    before.initialDescription !== after.initialDescription &&
    "The description changed.",
    before.currentProcess !== after.currentProcess &&
    "The current process changed.",
  ].filter((n) => n !== false);
  return notes.length > 0 ? notes.join(" ") : null;
}

export function submit(request: Request, actor: Person, at: string): Request {
  checkTransition(request, actor, "submit");
  return applyTransition(request, actor, "submit", at);
}

export function withdraw(
  request: Request,
  actor: Person,
  reason: string,
  at: string,
): Request {
  checkTransition(request, actor, "withdraw");
  const note = reason.trim() || null;
  return {
    ...applyTransition(request, actor, "withdraw", at, note),
    closedReason: note,
  };
}

export function decline(
  request: Request,
  actor: Person,
  reason: string,
  at: string,
): Request {
  checkTransition(request, actor, "decline");
  const note = reason.trim();
  if (!note) {
    throw new DomainError(
      "invalid_input",
      "Say why you are declining, so the outcome owner knows.",
    );
  }
  return {
    ...applyTransition(request, actor, "decline", at, note),
    closedReason: note,
  };
}

/** A draft, or a request still open: what can be closed as a duplicate. */
export const DUPLICATE_FROM: readonly RequestStatus[] = [
  "draft",
  "discussing",
  "ready_for_agreement",
  "agreed",
  "building",
];

/**
 * Closes a request that asks for what `of` already asks for. Its outcome
 * owner or any builder can, so a builder can close repeats a tool logged as
 * drafts. A request can't repeat itself, or a closed request.
 */
export function closeAsDuplicate(
  request: Request,
  of: Request,
  actor: Person,
  at: string,
): Request {
  refuseStandIn(actor, "close a request as a duplicate");
  if (actor.userId !== request.outcomeOwnerId && !actor.isBuilder) {
    throw new DomainError(
      "not_allowed",
      "Only the outcome owner or a builder can close a request as a duplicate.",
    );
  }
  if (!DUPLICATE_FROM.includes(request.status)) {
    throw new DomainError(
      "invalid_state",
      `Can't close a request that is ${
        statusWords(request.status)
      } as a duplicate; it must be a draft or still open.`,
    );
  }
  if (of.id === request.id) {
    throw new DomainError(
      "invalid_input",
      "A request can't be a duplicate of itself.",
    );
  }
  if (isClosed(of)) {
    throw new DomainError(
      "invalid_state",
      `Can't close it as a duplicate of a request that is ${
        statusWords(of.status)
      }; name one that is still open.`,
    );
  }
  return {
    ...request,
    status: "duplicate",
    duplicateOf: of.id,
    updatedAt: at,
    transitions: [...request.transitions, {
      from: request.status,
      to: "duplicate",
      action: "closeAsDuplicate",
      by: actor.userId,
      at,
      note: null,
    }],
  };
}

/**
 * Records that someone else asked for what `request` asks for, so the need
 * builds consensus instead of being logged again. Its outcome owner or any
 * builder can, so a tool acting as a builder can add the people it finds
 * asking. A request closed as a duplicate is refused: add to the one it
 * repeats. The same sourceRef, or the same email, again changes nothing.
 */
export function addRequester(
  request: Request,
  actor: Person,
  input: { name: string; email?: string; sourceRef: string; note?: string },
  at: string,
): Request {
  refuseStandIn(actor, "add a requester");
  if (actor.userId !== request.outcomeOwnerId && !actor.isBuilder) {
    throw new DomainError(
      "not_allowed",
      "Only the outcome owner or a builder can add a requester.",
    );
  }
  const name = input.name.trim();
  const sourceRef = input.sourceRef.trim();
  const email = input.email?.trim().toLowerCase() || null;
  if (!name || !sourceRef) {
    throw new DomainError(
      "invalid_input",
      "Say who asked (name) and where the ask was found (sourceRef).",
    );
  }
  // A retry changes nothing, even after the request was closed as a repeat.
  const already = request.requesters ?? [];
  if (
    already.some((r) =>
      r.sourceRef === sourceRef || (email !== null && r.email === email)
    )
  ) return request;
  if (request.status === "duplicate") {
    throw new DomainError(
      "invalid_state",
      "This request is closed as a duplicate; add the requester to the request it repeats.",
    );
  }
  if (already.length >= MAX_REQUESTERS) {
    throw new DomainError(
      "invalid_input",
      `This request already has ${MAX_REQUESTERS} requesters, the most it keeps.`,
    );
  }
  return {
    ...request,
    requesters: [...already, {
      name: name.slice(0, 200),
      email,
      sourceRef: sourceRef.slice(0, 500),
      note: (input.note ?? "").trim().slice(0, 2_000),
      addedBy: actor.userId,
      addedAt: at,
    }],
    updatedAt: at,
  };
}

/** The most requesters a request keeps. */
export const MAX_REQUESTERS = 200;

/**
 * Takes away the requester added from `sourceRef`, such as a wrong match, so
 * they no longer count as asking. Its outcome owner or any builder can, on any
 * request. One not there changes nothing.
 */
export function removeRequester(
  request: Request,
  actor: Person,
  sourceRef: string,
  at: string,
): Request {
  refuseStandIn(actor, "remove a requester");
  if (actor.userId !== request.outcomeOwnerId && !actor.isBuilder) {
    throw new DomainError(
      "not_allowed",
      "Only the outcome owner or a builder can remove a requester.",
    );
  }
  const ref = sourceRef.trim();
  const already = request.requesters ?? [];
  if (!already.some((r) => r.sourceRef === ref)) return request;
  return {
    ...request,
    requesters: already.filter((r) => r.sourceRef !== ref),
    updatedAt: at,
  };
}

export function requireOpen(request: Request, doing: string): void {
  if (request.status === "draft") {
    throw new DomainError(
      "invalid_state",
      `Submit the request before ${doing}.`,
    );
  }
  if (isClosed(request)) {
    throw new DomainError(
      "invalid_state",
      `The request is ${request.status}, so nobody can ${doing} now.`,
    );
  }
}

export function joinAsBuilder(
  request: Request,
  actor: Person,
  at: string,
): Request {
  refuseStandIn(actor, "join a request on its own; the person invites it");
  if (!actor.isBuilder) {
    throw new DomainError("not_allowed", "Only builders can join a request.");
  }
  requireOpen(request, "joining");
  if (participantOf(request, actor.userId)) return request;
  return {
    ...request,
    updatedAt: at,
    participants: [
      ...request.participants,
      {
        userId: actor.userId,
        name: actor.name,
        email: actor.email,
        role: "builder",
        invitedBy: null,
        joinedAt: at,
      },
    ],
  };
}

export function inviteParticipant(
  request: Request,
  actor: Person,
  invitee: Person,
  role: Exclude<Role, "outcome_owner">,
  at: string,
): Request {
  const actorRole = requirePermission(request, actor, "invite");
  if (actorRole === "builder" && role === "observer") {
    throw new DomainError(
      "not_allowed",
      "As a builder you can invite builders and reviewers only.",
    );
  }
  requireOpen(request, "inviting people");
  if (invitee.standIn) {
    throw new DomainError(
      "not_allowed",
      `${invitee.name} is a stand-in agent; it joins only when one person is both requester and builder, on its turn.`,
    );
  }
  if (participantOf(request, invitee.userId)) {
    throw new DomainError(
      "invalid_state",
      `${invitee.name} is already part of this request.`,
    );
  }
  if (role === "builder" && !invitee.isBuilder) {
    throw new DomainError(
      "invalid_input",
      `${invitee.name} isn't a builder; invite them as an observer or a reviewer.`,
    );
  }
  return {
    ...request,
    updatedAt: at,
    participants: [
      ...request.participants,
      {
        userId: invitee.userId,
        name: invitee.name,
        email: invitee.email,
        role,
        invitedBy: actor.userId,
        joinedAt: at,
      },
    ],
  };
}

/** The outcome owner removes someone, or anyone else leaves. */
export function removeParticipant(
  request: Request,
  actor: Person,
  userId: string,
  at: string,
): Request {
  if (!participantOf(request, actor.userId)) {
    throw new DomainError("not_allowed", "You aren't part of this request.");
  }
  if (userId === request.outcomeOwnerId) {
    throw new DomainError(
      "invalid_input",
      "The outcome owner can't be removed.",
    );
  }
  if (userId !== actor.userId) {
    requirePermission(request, actor, "removeParticipant");
  }
  if (!participantOf(request, userId)) {
    throw new DomainError(
      "not_found",
      "That person isn't part of this request.",
    );
  }
  return {
    ...request,
    updatedAt: at,
    participants: request.participants.filter((p) => p.userId !== userId),
  };
}

/**
 * The outcome owner hands the request to someone else in the people list,
 * such as the person who asked for a request a bot logged. The new owner
 * takes over every outcome owner's step; the old one stays on as an
 * observer, so they can still read it, until someone takes them off.
 */
export function transferOwnership(
  request: Request,
  actor: Person,
  to: Person,
  at: string,
): Request {
  if (!participantOf(request, actor.userId)) {
    throw new DomainError("not_allowed", "You aren't part of this request.");
  }
  if (actor.userId !== request.outcomeOwnerId) {
    throw new DomainError(
      "not_allowed",
      "Only the outcome owner can hand the request to someone else.",
    );
  }
  if (isClosed(request)) {
    throw new DomainError(
      "invalid_state",
      `The request is ${request.status}, so its outcome owner can't change.`,
    );
  }
  if (to.userId === request.outcomeOwnerId) {
    throw new DomainError(
      "invalid_input",
      `${to.name} is already the outcome owner.`,
    );
  }
  refuseStandIn(to, "own a request");
  const from = participantOf(request, request.outcomeOwnerId)!;
  const others = request.participants.filter((p) =>
    p.userId !== from.userId && p.userId !== to.userId
  );
  const already = participantOf(request, to.userId);
  return {
    ...request,
    outcomeOwnerId: to.userId,
    updatedAt: at,
    participants: [
      {
        userId: to.userId,
        name: already?.name ?? to.name,
        email: already?.email ?? to.email,
        role: "outcome_owner",
        invitedBy: already ? already.invitedBy : actor.userId,
        joinedAt: already?.joinedAt ?? at,
      },
      ...others,
      { ...from, role: "observer" },
    ],
    transitions: [...request.transitions, {
      from: request.status,
      to: request.status,
      action: "transferOwnership",
      by: actor.userId,
      at,
      note: `Outcome owner changed from ${from.name} to ${
        already?.name ?? to.name
      }.`,
    }],
  };
}
