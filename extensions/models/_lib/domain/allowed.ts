import { currentBuild, hasAgreedReleaseCheck } from "./build.ts";
import { openQuestions } from "./discussion.ts";
import { DomainError } from "./errors.ts";
import {
  type Action,
  ACTIONS,
  checkTransition,
  isClosed,
} from "./lifecycle.ts";
import { type Person, type Request, specKind } from "./model.ts";
import { can, canRead, canStartBuilding, roleOf } from "./permissions.ts";
import { canEditDetails } from "./request.ts";
import {
  BUILT_FROM_AGREED,
  latestAgreed,
  latestSpecification,
  specificationProblems,
} from "./specification.ts";

/** What a stand-in agent may be offered; see STAND_IN_PERMISSIONS. */
const STAND_IN_ACTIONS: readonly string[] = [
  "message",
  "editSpecification",
  "propose",
  "revise",
];

export type AllowedAction =
  | Action
  | "editDetails"
  | "editSpecification"
  | "startBuilding"
  | "recordBuildResult"
  | "recordDelivery"
  | "recordRouterTest"
  | "recordAcceptanceTest"
  | "export"
  | "message"
  | "invite"
  | "transferOwnership"
  | "join";

/**
 * Whether the draft spec could be proposed now. Proposing is refused until it
 * can, so a button for it is offered only then.
 */
export function readyToPropose(request: Request): boolean {
  const latest = latestSpecification(request);
  return latest?.status === "draft" &&
    specificationProblems(latest.content, request.requestedPhrase).length ===
      0 &&
    openQuestions(request).length === 0;
}

/**
 * What this person may do to the request right now, so a client can show only
 * the buttons the API would accept. The API still checks every call.
 */
export function allowedActions(
  request: Request,
  person: Person,
): AllowedAction[] {
  if (!canRead(request, person)) return [];
  const open = request.status !== "draft" && !isClosed(request);
  const role = roleOf(request, person.userId);
  if (!role) return open && person.isBuilder ? ["join"] : [];

  const allowed: AllowedAction[] = ACTIONS.filter((action) => {
    // Starting to build, or recording a build result, takes these, so they
    // aren't offered as plain transitions.
    if (action === "build" || action === "release") return false;
    if (action === "agree" && openQuestions(request).length > 0) return false;
    try {
      checkTransition(request, person, action);
      return true;
    } catch (e) {
      if (e instanceof DomainError) return false;
      throw e;
    }
  });
  if (role === "outcome_owner" && canEditDetails(request)) {
    allowed.push("editDetails");
  }
  if (role === "outcome_owner" && !isClosed(request)) {
    allowed.push("transferOwnership");
  }
  if (
    can(role, "editSpecification") &&
    (request.status === "draft" || request.status === "discussing")
  ) {
    allowed.push("editSpecification");
  }
  if (
    canStartBuilding(role, person) && request.status === "agreed" &&
    hasAgreedReleaseCheck(request)
  ) {
    allowed.push("startBuilding");
  }
  const built = BUILT_FROM_AGREED.includes(request.status);
  if (can(role, "recordBuildResult") && built) {
    allowed.push("recordBuildResult");
  }
  const agreed = latestAgreed(request)?.content;
  // With no factory, a builder records the version delivered by hand; only
  // an app spec's acceptance test can release it (#132).
  if (
    canStartBuilding(role, person) && built && agreed &&
    specKind(agreed) === "app"
  ) {
    allowed.push("recordDelivery");
  }
  // The owner tries a published build: a recipe through puddlerouter, an app
  // against its acceptance criteria.
  const tested = agreed && specKind(agreed) === "app"
    ? "recordAcceptanceTest"
    : "recordRouterTest";
  if (
    can(role, tested) &&
    (request.status === "building" || request.status === "released") &&
    currentBuild(request)?.result.published
  ) {
    allowed.push(tested);
  }
  // Exporting leaves the status as it is, so it isn't a transition.
  if (can(role, "export") && built) allowed.push("export");
  if (open && can(role, "message")) allowed.push("message");
  if (open && can(role, "invite")) allowed.push("invite");
  // A stand-in agent never decides: only the steps the API lets it take.
  return person.standIn
    ? allowed.filter((a) => STAND_IN_ACTIONS.includes(a))
    : allowed;
}
