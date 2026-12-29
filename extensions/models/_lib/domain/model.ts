import { z } from "npm:zod@4.6.7";
import type { BuildResult, BuildResultV1, Delivery } from "./build_result.ts";

export const REQUEST_STATUSES = [
  "draft",
  "discussing",
  "ready_for_agreement",
  "agreed",
  "building",
  "released",
  "withdrawn",
  "declined",
  "duplicate",
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export const TERMINAL_STATUSES: readonly RequestStatus[] = [
  "withdrawn",
  "declined",
  "duplicate",
];

export const ROLES = [
  "outcome_owner",
  "builder",
  "observer",
  "reviewer",
] as const;
export type Role = (typeof ROLES)[number];

/** The roles a stand-in agent can take for a person who holds both. */
export const STAND_IN_ROLES = ["requester", "builder"] as const;
export type StandInRole = (typeof STAND_IN_ROLES)[number];

/**
 * Who is acting. `isBuilder` says they are one of the platform's builders.
 * `standIn` marks an agent that stands in for that role when one person
 * holds both; it may talk, draft and propose, but never decide.
 */
export interface Person {
  userId: string;
  name: string;
  email: string;
  isBuilder: boolean;
  standIn?: StandInRole;
  /**
   * The email of the person this agent takes steps for with Quick Agree,
   * within the limits set on the behavior. Absent: it acts for nobody.
   */
  actsFor?: string;
  /**
   * Their swamp serve login, such as `user:alice`: the Capture app acts as
   * them when that login runs one of its steps. Absent: the app can't.
   */
  principal?: string;
}

/** A swamp serve login as serve names a signed-in user, such as user:alice. */
export const PRINCIPAL_PATTERN = /^user:\S{1,200}$/;

/** Name and email are copied when someone joins, so exports read the same later. */
export interface Participant {
  userId: string;
  name: string;
  email: string;
  role: Role;
  invitedBy: string | null;
  joinedAt: string;
}

export const MESSAGE_KINDS = ["comment", "question", "decision"] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

export interface Message {
  id: string;
  authorId: string;
  authorName: string;
  kind: MessageKind;
  body: string;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  resolutionMessageId: string | null;
}

const text = z.string().max(10_000);
const list = z.array(z.string().max(2_000)).max(100);

export const PIECE_SHAPES = ["int", "repo", "word"] as const;

/**
 * What a recipe must answer, not how it is built: the builder picks the
 * pattern, extension and method. The first example is the request's
 * requested phrase, when it has one.
 */
export const RecipeSchema = z.object({
  /** A turn it must answer, and what the answer shows. */
  examples: z
    .array(
      z.object({
        phrase: z.string().trim().min(1).max(500),
        answer: z.string().max(2_000),
      }),
    )
    .max(50),
  /** What is taken from the phrase, and its shape. */
  pieces: z
    .array(
      z.object({
        name: z.string().min(1).max(40),
        shape: z.enum(PIECE_SHAPES),
      }),
    )
    .max(20)
    .default([]),
  /** What to say when there is nothing to show. */
  whenEmpty: z.string().max(2_000).default(""),
  /** What a router's search found, for the builder to start from. */
  candidateExtensions: z.array(z.string().min(1).max(200)).max(50).default(
    [],
  ),
});
export type Recipe = z.infer<typeof RecipeSchema>;

export const EFFECT_KINDS = ["read", "write"] as const;

/**
 * Whether the agreed outcome only reads, or also changes things, and what it
 * changes, in plain words. It says what it may change, not how. A spec with
 * none counts as `write` for anyone acting on it, so a missing field is never
 * taken as safe.
 */
export const EffectsSchema = z.object({
  kind: z.enum(EFFECT_KINDS),
  changes: z.array(z.string().trim().min(1).max(500)).max(50).default([]),
}).superRefine(({ kind, changes }, ctx) => {
  if (kind === "write" && changes.length === 0) {
    ctx.addIssue({
      code: "custom",
      path: ["changes"],
      message: "Say what it changes: a write outcome needs at least one.",
    });
  }
  if (kind === "read" && changes.length > 0) {
    ctx.addIssue({
      code: "custom",
      path: ["changes"],
      message: "A read outcome changes nothing, so it has no changes.",
    });
  }
});
export type Effects = z.infer<typeof EffectsSchema>;

export const CHANGE_KINDS = ["new", "update"] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

/**
 * A published extension's name in the puddleworks collective, such as
 * `@puddleworks/capture`: one segment, as a factory names the extension it
 * builds, so not a behavior type such as `@puddleworks/capture/requests`.
 */
export const PUDDLEWORKS_EXTENSION = /^@puddleworks\/[a-z0-9][a-z0-9-]*$/;

/**
 * Whether building it makes a new extension or updates a published one, and
 * which, so a factory can send an update to that extension's own factory.
 * A spec with none hasn't said: it is unknown, never taken as new.
 */
export const ChangeSchema = z.object({
  kind: z.enum(CHANGE_KINDS),
  extension: z.string().trim().max(200).optional(),
}).superRefine(({ kind, extension }, ctx) => {
  if (
    kind === "update" &&
    !(extension !== undefined && PUDDLEWORKS_EXTENSION.test(extension))
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["extension"],
      message:
        "Name the extension it updates, as @puddleworks/<name>: an update needs one.",
    });
  }
  if (kind === "new" && extension !== undefined) {
    ctx.addIssue({
      code: "custom",
      path: ["extension"],
      message:
        "A new extension has no published name to update: leave extension out.",
    });
  }
});
export type Change = z.infer<typeof ChangeSchema>;

/**
 * What the spec describes: a `recipe`, the phrases a router must answer, or
 * an `app` that isn't answered through a router, released on the outcome
 * owner's acceptance test of each criterion instead.
 */
export const SPEC_KINDS = ["recipe", "app"] as const;
export type SpecKind = (typeof SPEC_KINDS)[number];

/** How much could go wrong if it is wrong. */
export const RISKS = ["low", "medium", "high"] as const;
export type Risk = (typeof RISKS)[number];
/** How much there is to it. */
export const COMPLEXITIES = ["small", "large"] as const;
export type Complexity = (typeof COMPLEXITIES)[number];

export const SpecificationContentSchema = z.object({
  /**
   * Optional: none means `recipe`, as every spec was before kinds, so a spec
   * saved or agreed then reads and hashes as it did.
   */
  kind: z.enum(SPEC_KINDS).optional(),
  problemStatement: text,
  desiredOutcome: text,
  scope: z.object({ in: list, out: list }),
  constraints: list,
  assumptions: list,
  acceptanceCriteria: z
    .array(
      z.object({ id: z.string().min(1).max(40), text: z.string().max(2_000) }),
    )
    .max(100),
  /**
   * A recipe spec needs one to be proposed; an app spec doesn't. Specs saved
   * before recipes have none.
   */
  recipe: RecipeSchema.optional(),
  /** Whether it reads or writes. Optional: none counts as write. */
  effects: EffectsSchema.optional(),
  /**
   * Whether it builds a new extension or updates a published one. Optional:
   * none means not said, so a spec from before it reads and hashes as it did.
   */
  change: ChangeSchema.optional(),
  /**
   * How risky and how big it is, said together, so Define is in proportion:
   * low and small needs only acceptance criteria and effects; medium or high
   * risk also needs the four below. Neither: the full spec, as before.
   */
  risk: z.enum(RISKS).optional(),
  complexity: z.enum(COMPLEXITIES).optional(),
  /** What it must keep safe, and how, in plain words. */
  security: list.optional(),
  /** Who else must approve it besides the outcome owner, by name or email. */
  approvers: list.optional(),
  /** Where it runs and what it runs with. */
  environment: text.optional(),
  /** How it must behave once running: who looks after it, and what happens when it fails. */
  operationalExpectations: list.optional(),
});
export type SpecificationContent = z.infer<typeof SpecificationContentSchema>;

/** The spec's kind, reading none as `recipe`. */
export function specKind(content: SpecificationContent): SpecKind {
  return content.kind ?? "recipe";
}

export const SPEC_STATUSES = [
  "draft",
  "proposed",
  "changes_requested",
  "agreed",
  "superseded",
] as const;
export type SpecStatus = (typeof SPEC_STATUSES)[number];

export interface SpecificationVersion {
  version: number;
  status: SpecStatus;
  content: SpecificationContent;
  basedOnMessageIds: string[];
  /** Why it changed from the version before, when it was uploaded as a revision. */
  changeSummary?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface Agreement {
  specVersion: number;
  agreedBy: string;
  agreedAt: string;
  /** SHA-256 of specHashInput(content), worked out by the caller. */
  specHash: string;
}

export const EXPORT_FORMATS = ["outcome-spec/v1+json", "markdown"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export interface ExportRecord {
  specVersion: number;
  format: ExportFormat;
  exportedBy: string;
  exportedAt: string;
}

/** A build result as it was recorded, against the agreed version it built. */
export interface BuildResultRecord {
  specVersion: number;
  recordedBy: string;
  recordedAt: string;
  /** A build result from a factory, or a delivery a builder recorded by hand. */
  result: BuildResult | Delivery;
  /**
   * Set when this only added examples to the build recorded before it under
   * the same label (#166). Absent on every other record.
   */
  addsExamples?: true;
}

/** What came back when a phrase was sent through puddlerouter. */
export const ROUTER_TEST_OUTCOMES = [
  "answered",
  "answered-after-yes",
  "not-answered",
] as const;
export type RouterTestOutcome = (typeof ROUTER_TEST_OUTCOMES)[number];

/**
 * The outcome owner sending the agreed phrases through puddlerouter on their
 * own desk, with one version of the extension installed.
 */
export interface RouterTest {
  /** The extension version installed when the phrases went through. */
  version: string;
  results: {
    phrase: string;
    outcome: RouterTestOutcome;
    note: string | null;
  }[];
  recordedBy: string;
  recordedAt: string;
}

/** How one acceptance criterion came out when the outcome owner tried it. */
export const ACCEPTANCE_TEST_OUTCOMES = ["passed", "failed"] as const;
export type AcceptanceTestOutcome = (typeof ACCEPTANCE_TEST_OUTCOMES)[number];

/**
 * The outcome owner trying an app spec's published version against each
 * agreed acceptance criterion, as a router test does for a recipe.
 */
export interface AcceptanceTest {
  /** The extension version they tried. */
  version: string;
  results: {
    criterionId: string;
    outcome: AcceptanceTestOutcome;
    note: string | null;
  }[];
  recordedBy: string;
  recordedAt: string;
}

/** How one example in the agreed recipe came out in a build. */
export interface ExampleCheck {
  phrase: string;
  /** It is the request's requested phrase. */
  requested: boolean;
  outcome: "passed" | "failed" | "missing";
  detail: string | null;
  /**
   * What the outcome owner's router test of the published version said for
   * it; null before one covers it.
   */
  routerTest:
    | { outcome: RouterTestOutcome; note: string | null; recordedAt: string }
    | null;
  /** What a v1 builder reported about puddlerouter; null when not said. */
  recipeId: string | null;
  router: NonNullable<BuildResultV1["examples"]>[number]["router"] | null;
}

/** Someone who logged a request for the person who asked. Not a participant. */
export interface LoggedBy {
  userId: string;
  name: string;
  email: string;
  /** Where it came from, such as a router turn id; null if not said. */
  sourceRef: string | null;
}

/**
 * Someone else who asked for what a request asks for. They need not be in the
 * people list: a tool such as Harvester names a team. `sourceRef` says where
 * the ask was found and is unique on a request, so adding it again is a no-op.
 */
export interface Requester {
  name: string;
  email: string | null;
  sourceRef: string;
  /** What they said, in their words; blank when nothing was given. */
  note: string;
  addedBy: string;
  addedAt: string;
}

/** Whether a request looks like reuse, smoosh or create, from a registry search. */
export const REUSE_SUGGESTIONS = ["reuse", "smoosh", "create"] as const;
export type ReuseSuggestion = (typeof REUSE_SUGGESTIONS)[number];

/**
 * A hint, not a decision: what a search suggests, and the verdicts of the
 * Factory's reuse check (`assess`) it could become once a builder has checked
 * each candidate fits.
 */
export interface ReuseHint {
  suggestion: ReuseSuggestion;
  verdicts: string[];
  reason: string;
}

/** Something that may stop another team adopting an extension, from Search. */
export interface AdoptionBarrier {
  key: string;
  text: string;
}

/** One extension Search found. Searches saved before Search have only the first three fields. */
export interface FoundExtension {
  name: string;
  description: string;
  labels: string[];
  /** Found in one of the organisation's own collectives. */
  fromCollective?: boolean;
  version?: string | null;
  /** The registry facts and review Search read; kept as Search wrote them. */
  facts?: Record<string, unknown> | null;
  barriers?: AdoptionBarrier[];
}

/**
 * What Search found when the request was logged: Search's
 * `puddleworks.dev/search-result/v1`, as Capture keeps it. `ok` is false when
 * the search failed, Search isn't installed, or there was nothing to search
 * for; then nothing was found and there is no hint. A request logged before
 * Search was its own component has a search without `format`, `scope` or
 * barriers, and reads the same way.
 */
export interface RegistrySearch {
  format?: string;
  ref?: string | null;
  query: string;
  scope?: { collectives: string[]; registry: boolean };
  filters: { label: string; contentType: string; licensed: boolean };
  searchedAt: string;
  ok: boolean;
  /**
   * `false` when the repository has no Search behavior to ask, so the page
   * shows nothing about it. Absent whenever Search was there to be asked.
   */
  setUp?: false;
  found: FoundExtension[];
  hint: ReuseHint | null;
}

export interface Transition {
  from: RequestStatus;
  to: RequestStatus;
  action: string;
  by: string;
  at: string;
  note: string | null;
  /** Set when an agent took the step for the outcome owner (Quick Agree). */
  onBehalf?: { of: string; agentName: string };
}

/**
 * One request and everything on it. Plain, serialisable data: every domain
 * function takes one and returns a new one, never changing its argument.
 */
export interface Request {
  id: string;
  title: string;
  initialDescription: string;
  currentProcess: string;
  /**
   * The turn a router couldn't answer, which the recipe must answer as
   * asked. It never changes once recorded. Absent when none was given.
   */
  requestedPhrase?: string;
  outcomeOwnerId: string;
  /**
   * Who logged it for the outcome owner, such as a router's bot account, and
   * where from. Absent when the outcome owner raised it themselves.
   */
  loggedBy?: LoggedBy;
  status: RequestStatus;
  closedReason: string | null;
  /** The id of the request this one repeats, once closed as its duplicate. */
  duplicateOf?: string;
  /**
   * Others who asked for the same thing after it was logged, such as a team a
   * tool found asking. Absent on older requests: read it as none.
   */
  requesters?: Requester[];
  participants: Participant[];
  messages: Message[];
  specifications: SpecificationVersion[];
  agreements: Agreement[];
  exports: ExportRecord[];
  buildResults: BuildResultRecord[];
  /** Absent on a request saved before router tests: read it as none. */
  routerTests?: RouterTest[];
  /** An app spec's acceptance tests. Absent on older requests: read it as none. */
  acceptanceTests?: AcceptanceTest[];
  /** The registry search made when it was logged. Absent: none was made. */
  registrySearch?: RegistrySearch;
  transitions: Transition[];
  createdAt: string;
  updatedAt: string;
}

export const NewRequestSchema = z.object({
  id: z.string().min(1).max(100),
  title: z.string().trim().min(1, "Give the request a title.").max(200),
  initialDescription: z.string().trim().max(20_000),
  currentProcess: z.string().trim().max(20_000).default(""),
  /** Blank means none. */
  phrase: z.string().trim().max(500).optional(),
  candidateExtensions: z.array(z.string().trim().min(1).max(200)).max(50)
    .default([]),
  /** Starts the draft spec saying whether it builds new or updates one. */
  change: ChangeSchema.optional(),
});
export type NewRequest = z.input<typeof NewRequestSchema>;
