import { DomainError } from "./errors.ts";
import type { Participant, Person, Request, Role } from "./model.ts";

export type Permission =
  | "message"
  | "resolveQuestion"
  | "editSpecification"
  | "propose"
  | "requestChanges"
  | "agree"
  | "invite"
  | "removeParticipant"
  | "withdraw"
  | "decline"
  | "export"
  | "revise"
  | "startBuilding"
  | "recordBuildResult"
  | "recordRouterTest"
  | "recordAcceptanceTest";

const GRANTS: Record<Role, readonly Permission[]> = {
  outcome_owner: [
    "message",
    "resolveQuestion",
    "editSpecification",
    "propose",
    "requestChanges",
    "agree",
    "invite",
    "removeParticipant",
    "withdraw",
    "export",
    "revise",
    "startBuilding",
    "recordBuildResult",
    // The person who asked tries it on their own desk; a builder can't say so for them.
    "recordRouterTest",
    "recordAcceptanceTest",
  ],
  // A builder may invite builders and reviewers only; inviteParticipant checks that.
  builder: [
    "message",
    "resolveQuestion",
    "editSpecification",
    "propose",
    "requestChanges",
    "invite",
    "decline",
    "export",
    "revise",
    "startBuilding",
    "recordBuildResult",
  ],
  observer: [],
  // Reviews the spec while it is frozen for agreement; changes nothing in it.
  reviewer: ["message", "requestChanges"],
};

/**
 * All a stand-in agent may do, whatever its role on the request: talk, draft
 * and propose, including a revision. Agreeing, asking for changes, resolving
 * questions, recording builds and router tests, withdrawing and every other
 * decision stay with a person.
 */
export const STAND_IN_PERMISSIONS: readonly Permission[] = [
  "message",
  "editSpecification",
  "propose",
  "revise",
];

/** Refuses a stand-in agent, for a step that isn't a permission. */
export function refuseStandIn(actor: Person, doing: string): void {
  if (actor.standIn) {
    throw new DomainError(
      "not_allowed",
      `A stand-in agent can't ${doing}; a person decides that.`,
    );
  }
}

export function can(role: Role, permission: Permission): boolean {
  return GRANTS[role].includes(permission);
}

/**
 * Starting says work is under way, so it is a builder's to say: a builder on
 * the request, or its outcome owner when the people list marks them a builder.
 */
export function canStartBuilding(role: Role, person: Person): boolean {
  return can(role, "startBuilding") &&
    (role !== "outcome_owner" || person.isBuilder);
}

export function participantOf(
  request: Request,
  userId: string,
): Participant | undefined {
  return request.participants.find((p) => p.userId === userId);
}

export function roleOf(request: Request, userId: string): Role | undefined {
  return participantOf(request, userId)?.role;
}

/** A draft is the outcome owner's alone; after that any builder may look before joining. */
export function canRead(request: Request, person: Person): boolean {
  if (participantOf(request, person.userId)) return true;
  return request.status !== "draft" && person.isBuilder;
}

const PERMISSION_WORDS: Record<Permission, string> = {
  message: "post messages",
  resolveQuestion: "resolve questions",
  editSpecification: "edit the specification",
  propose: "propose the specification for agreement",
  requestChanges: "ask for changes",
  agree: "agree to the specification",
  invite: "invite people",
  removeParticipant: "remove people",
  withdraw: "withdraw the request",
  decline: "decline the request",
  export: "export the specification",
  revise: "revise the specification",
  startBuilding: "start building",
  recordBuildResult: "record a build result",
  recordRouterTest: "record a puddlerouter test",
  recordAcceptanceTest: "record an acceptance test",
};

const ROLE_WORDS: Record<Role, string> = {
  outcome_owner: "the outcome owner",
  builder: "a builder",
  observer: "an observer",
  reviewer: "a reviewer",
};

export function roleWords(role: Role): string {
  return ROLE_WORDS[role];
}

/** The acting person's role, or a not_allowed error saying why not. */
export function requirePermission(
  request: Request,
  actor: Person,
  permission: Permission,
): Role {
  const role = roleOf(request, actor.userId);
  if (!role) {
    throw new DomainError("not_allowed", "You aren't part of this request.");
  }
  if (!can(role, permission)) {
    throw new DomainError(
      "not_allowed",
      `As ${ROLE_WORDS[role]} you can't ${PERMISSION_WORDS[permission]}.`,
    );
  }
  if (!STAND_IN_PERMISSIONS.includes(permission)) {
    refuseStandIn(actor, PERMISSION_WORDS[permission]);
  }
  return role;
}
