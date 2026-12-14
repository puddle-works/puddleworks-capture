// Every step Capture's rules can allow a person on a request (allowedActions),
// and how Slack and the Capture app give it to them. Both take their steps
// from here, as does the app-step workflow, so a step the rules gain can't be
// left out of one of them.
import type { AllowedAction } from "../domain/allowed.ts";

/**
 * How a surface gives a step: `button` takes it at once, `form` opens a form
 * for what it needs first, `reply` is the reply box (in Slack, a reply in the
 * thread), and `command` names it with its swamp command.
 */
export type Offer = "button" | "form" | "reply" | "command";

export interface SurfaceStep {
  /** The step's name on a button or in a list. */
  label: string;
  /** The requests behavior's method that takes it. */
  method: string;
  /** Whether its command needs more inputs than the request and person. */
  inputs: boolean;
  offer: Offer;
}

export const SURFACE_STEPS: Record<AllowedAction, SurfaceStep> = {
  submit: { label: "Submit", method: "submit", inputs: false, offer: "button" },
  propose: {
    label: "Propose",
    method: "propose",
    inputs: false,
    offer: "button",
  },
  // A button that names the version on screen.
  agree: { label: "Agree", method: "agree", inputs: true, offer: "button" },
  requestChanges: {
    label: "Ask for changes",
    method: "request_changes",
    inputs: false,
    offer: "form",
  },
  revise: {
    label: "Revise",
    method: "revise",
    inputs: false,
    offer: "command",
  },
  withdraw: {
    label: "Withdraw",
    method: "withdraw",
    inputs: false,
    offer: "form",
  },
  decline: {
    label: "Decline",
    method: "decline",
    inputs: true,
    offer: "command",
  },
  // allowedActions offers startBuilding and recordBuildResult in their place.
  build: {
    label: "Build",
    method: "start_building",
    inputs: false,
    offer: "command",
  },
  release: {
    label: "Release",
    method: "record_build_result",
    inputs: true,
    offer: "command",
  },
  join: {
    label: "Join",
    method: "join_request",
    inputs: false,
    offer: "button",
  },
  editDetails: {
    label: "Edit details",
    method: "edit_details",
    inputs: true,
    offer: "command",
  },
  editSpecification: {
    label: "Edit spec",
    method: "edit_specification",
    inputs: true,
    offer: "form",
  },
  startBuilding: {
    label: "Start building",
    method: "start_building",
    inputs: false,
    offer: "button",
  },
  recordBuildResult: {
    label: "Record build",
    method: "record_build_result",
    inputs: true,
    offer: "form",
  },
  recordDelivery: {
    label: "Record delivery",
    method: "record_delivery",
    inputs: true,
    offer: "command",
  },
  recordRouterTest: {
    label: "Record router test",
    method: "record_router_test",
    inputs: true,
    offer: "form",
  },
  recordAcceptanceTest: {
    label: "Record acceptance test",
    method: "record_acceptance_test",
    inputs: true,
    offer: "form",
  },
  export: {
    label: "Export",
    method: "export_outcome_spec",
    inputs: false,
    offer: "command",
  },
  message: {
    label: "Reply",
    method: "post_message",
    inputs: true,
    offer: "reply",
  },
  invite: { label: "Invite", method: "invite", inputs: true, offer: "command" },
  transferOwnership: {
    label: "Transfer ownership",
    method: "transfer_ownership",
    inputs: true,
    offer: "command",
  },
};

const offered = (offer: Offer) =>
  (Object.keys(SURFACE_STEPS) as AllowedAction[]).filter((a) =>
    SURFACE_STEPS[a].offer === offer
  );

/** Steps both surfaces offer as buttons, in this order. */
export const BUTTON_STEPS: readonly AllowedAction[] = [
  ...offered("button"),
  ...offered("form"),
];

/** Steps that open a form first. */
export const FORM_STEPS: ReadonlySet<string> = new Set(offered("form"));

/** Whether a surface only names this step, with its command. */
export const commandOnly = (a: AllowedAction) =>
  SURFACE_STEPS[a].offer === "command";
