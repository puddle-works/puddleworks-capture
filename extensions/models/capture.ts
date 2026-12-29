/**
 * @puddleworks/capture/requests — Capture's requests, kept in swamp data
 *
 * Capture is where requests for small apps are raised, discussed and agreed.
 * Each method acts as one person in the people list, named by `as` (an
 * email) or the behavior's `defaultAs`, and Capture's rules decide what that
 * person may do: the outcome owner submits and agrees, builders join and
 * write the specification, observers read. Once it is agreed,
 * start_building marks it Building when work starts, and record_build_result
 * records what a build of it produced. It is Released once the published
 * recipe matches the agreed one and its outcome owner has sent every example
 * through puddlerouter with record_router_test.
 *
 * Output:
 * - `request`: one request and everything on it (`request-<id>`), a new
 *   version for every change. Each has a number, #1 for the first, which
 *   methods take in place of its id.
 * - `person`: someone in the people list (`person-<userId>`).
 * - `signedIn`: who a swamp serve login is, for the Capture app
 *   (`signed-in-<nonce>`), kept a day.
 * - `standInNext`: whether a stand-in's turn follows a step taken in the
 *   Capture app (`stand-in-next-<id>`), kept a day.
 * - `standInSeen`: how far the Capture app has followed a request for
 *   changes made elsewhere (`stand-in-seen-<id>`).
 * - `standInLock`: whether such a turn holds its request
 *   (`stand-in-lock-<id>`), so only one runs at a time.
 * - `usage`: the model tokens one run spent on a request, as its source
 *   reported them (`usage-<id>-<key>`, one for each source and ref).
 * - `view`: one request as the person asking sees it (`view-<id>`).
 * - `requestList`: the requests in one scope and status (`requests-<scope>-<status>`).
 * - `requestCount`: how many requests the person asking is on are in one stage,
 *   or in each (`request-count-<stage>`, `request-count-all`).
 * - `batchRun`: the last batch run_batch ran: each action's outcome, and each
 *   request's expected and actual state (`batch-latest`).
 * - `batchAnswer`: the lines batch_latest answers about it (`batch-answer-<show>`).
 * - `reviewPrompt`: what a reviewer of the frozen spec is asked (`review-prompt-<id>`).
 * - `standInPrompt`: what a stand-in agent is asked on its turn (`stand-in-prompt-<id>`).
 * - `outcomeSpec`: the outcome-spec/v1 document, written on agreeing and on
 *   each export (`outcome-spec-<id>`).
 * - `outcomeSpecMarkdown`: the same, as Markdown (`outcome-spec-md-<id>`).
 * - `exportResult`: what the last snapshot export wrote (`export-latest`).
 * - `importResult`: what the last import brought in (`import-latest`).
 *
 * @module
 */
import { z } from "npm:zod@4.6.7";
import {
  ACCEPTANCE_TEST_OUTCOMES,
  BATCH_ACTIONS,
  BATCH_ANSWERS,
  BATCH_OUTCOMES,
  type BatchAnswer,
  batchAnswer,
  type BatchRun,
  type Change,
  ChangeSchema,
  currentBuild,
  DISCUSSION_POINTS,
  type DiscussionPoint,
  DomainError,
  EXPECTED_STATES,
  EXPORT_FORMATS,
  isClosed,
  possibleDuplicates,
  PRINCIPAL_PATTERN,
  releaseProblems,
  REQUEST_STATUSES,
  requireSameRecorder,
  REVIEW_VERDICTS,
  ROLES,
  ROUTER_TEST_OUTCOMES,
  SPEC_KINDS,
  SpecificationContentSchema,
  STAGE_NAMES,
  STAND_IN_ROLES,
  StandInTurnSchema,
  triageMessage,
  usageTokens,
} from "./_lib/domain/index.ts";
import { runBatch } from "./_lib/capture/batch.ts";
import { readBatchFile } from "./_lib/capture/batch_file.ts";
import {
  createServices,
  requestEtag,
  type Services,
  sha256,
} from "./_lib/capture/services.ts";
import type { Snapshot } from "./_lib/capture/snapshot.ts";
import {
  APP_STEPS,
  appStepCall,
  type AppStepInput,
  changedSince,
  lockHeld,
  lockUntil,
  STAND_IN_AFTER,
  type StandInSeen,
} from "./_lib/capture/app_steps.ts";
import { readJsonInput } from "./_lib/capture/build_result_input.ts";
import { askSearch, searchCli } from "./_lib/capture/search_client.ts";
import type { Stored } from "./_lib/capture/ports.ts";
import { type StoreContext, SwampStore } from "./_lib/capture/swamp_store.ts";
import { toRequestView, toSummary } from "./_lib/capture/views.ts";

/** The behavior's settings: where request pages are served, and who acts by default. */
export const GlobalArgsSchema = z.object({
  appUrl: z.url().default("http://127.0.0.1:3002").describe(
    "Where the request pages are served, with no trailing slash. Exported outcome specs link to <appUrl>/requests/<id>.",
  ),
  defaultAs: z.email().optional().describe(
    "Who acts when a method's `as` is left out, such as the account a workflow logs requests for.",
  ),
  searchRegistry: z.boolean().default(true).describe(
    "Ask Search (@puddleworks/search) about every new request, adding what it finds to the request's candidate extensions, with each one's adoption barriers and a reuse, smoosh or create hint. false: Search isn't asked.",
  ),
  newSpecKind: z.enum(SPEC_KINDS).default("recipe").describe(
    "The kind of spec a new request starts with. recipe: the phrases puddlerouter answers, as before. app: released on its acceptance criteria, with no recipe, for a tracker without puddlerouter. A request raised with a phrase starts as a recipe either way, and existing specs keep their kind.",
  ),
  search: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/)
    .default("search").describe(
      "The name of the Search behavior to ask. If it isn't there, requests are logged without candidates.",
    ),
  standInAgent: z.string().trim().max(200).default("").describe(
    "The agent behavior stand-ins answer with after a step taken in the Capture app, such as a @mgreten/cli-agent behavior. Blank: the app brings in no stand-in.",
  ),
  standInTurnMinutes: z.number().int().min(1).max(55).default(25).describe(
    "How long a stand-in's turn the Capture app brings in may run, 1 to 55 minutes. The agent is stopped then (its wallTimeoutMs), and the turn holds its request 5 minutes longer, so two turns never overlap.",
  ),
  builderAgentAs: z.string().trim().max(200).default("").describe(
    "The builder agent's email in the people list (add_person standIn=builder), as on the Slack behavior. Blank: the app brings in no builder agent.",
  ),
  requesterAgentAs: z.string().trim().max(200).default("").describe(
    "The requester agent's email in the people list (add_person standIn=requester), as on the Slack behavior. Blank: the app brings in no requester agent.",
  ),
  quickAgreeMaxRisk: z.enum(["off", "low", "medium"]).default("off").describe(
    "The highest risk of spec Quick Agree may agree for an outcome owner (an agent with actsFor set). off: it agrees nothing, though it may still submit and withdraw.",
  ),
  quickAgreePerWeek: z.number().int().min(0).max(1000).default(100).describe(
    "The most requests Quick Agree may agree in any 7 days.",
  ),
  quickAgreePauseAt: z.number().int().min(0).max(10_000).default(50).describe(
    "Quick Agree pauses agreeing while this many agreed requests or more are waiting to be built, and starts again once fewer are.",
  ),
});
/** The settings, as the methods see them. */
export type GlobalArgs = z.infer<typeof GlobalArgsSchema>;

/**
 * A value given as itself or as JSON text, as the command line sends it.
 * Text that isn't JSON fails validation, saying so without repeating any of
 * it, instead of throwing.
 */
function jsonOr<T extends z.ZodType>(schema: T) {
  return z.preprocess((v, ctx) => {
    if (typeof v !== "string") return v;
    try {
      return JSON.parse(v);
    } catch {
      // The parser's own message can quote the text, so it isn't passed on.
      ctx.addIssue({ code: "custom", message: "isn't valid JSON." });
      return z.NEVER;
    }
  }, schema);
}

/** true or false, also as the text the command line sends. */
const flag = z.preprocess(
  (v) => (v === "true" ? true : v === "false" ? false : v),
  z.boolean(),
);

const as = z.email().optional().describe(
  "The email of the person acting; they must be in the people list. Defaults to the behavior's defaultAs.",
);
const id = z.string().min(1).max(100).describe(
  "The request's number, such as 12 or #12, or its id.",
);
const withId = z.object({ as, id });
/** A swamp serve login, as serve names a signed-in user. */
const principal = z.string().trim().regex(PRINCIPAL_PATTERN, {
  message: "is a swamp login such as user:alice.",
});
/** A discussion point; blank, as a workflow passes it, means none. */
const point = z.preprocess(
  (v) => (v === "" ? undefined : v),
  z.enum(DISCUSSION_POINTS).optional(),
);
const reason = (what: string) =>
  z.string().max(2_000).default("").describe(what);

/** One stage's count, as count_requests writes it. */
const StageCountSchema = z.object({
  stage: z.enum(REQUEST_STATUSES),
  name: z.string(),
  requests: z.number().int().min(0),
}).strict();

const SummarySchema = z.object({
  id: z.string(),
  number: z.number().int().nullable(),
  title: z.string(),
  status: z.enum(REQUEST_STATUSES),
  agreedVersion: z.number().int().nullable(),
  agreedAt: z.string().nullable(),
  outcomeOwner: z.object({ userId: z.string(), name: z.string() }),
  yourRole: z.enum(ROLES).nullable(),
  openQuestionCount: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
  // Absent from what was read before 2026.12.22.1.
  etag: z.string().optional().describe(
    "Raised by every change to the request; give it to run_batch, so an action on a request that changed since is skipped.",
  ),
  // scope=shared only.
  people: z.array(z.object({
    email: z.string(),
    name: z.string(),
    roles: z.array(z.enum(ROLES)),
  })).optional().describe(
    "scope=shared only: everyone on the request, by email, with their roles.",
  ),
});

/** Everyone on a request with their roles, for a Reservoir sender (ADR-0034). */
function peopleOf(
  request: { participants: { email: string; name: string; role: string }[] },
): { email: string; name: string; roles: (typeof ROLES)[number][] }[] {
  const byEmail = new Map<
    string,
    { email: string; name: string; roles: (typeof ROLES)[number][] }
  >();
  for (const p of request.participants) {
    const seen = byEmail.get(p.email) ??
      { email: p.email, name: p.name, roles: [] };
    const role = p.role as (typeof ROLES)[number];
    if (!seen.roles.includes(role)) seen.roles.push(role);
    byEmail.set(p.email, seen);
  }
  return [...byEmail.values()];
}

const OutcomeSpecSchema = z.looseObject({
  format: z.literal("puddleworks.dev/outcome-spec/v1"),
  request: z.looseObject({
    id: z.string(),
    title: z.string(),
    url: z.string(),
  }),
  specification: z.looseObject({ version: z.number().int() }),
  agreement: z.looseObject({ agreedAt: z.string(), specHash: z.string() }),
  exportedAt: z.string(),
});

interface CaptureContext extends StoreContext {
  globalArgs: GlobalArgs;
  repoDir: string;
  logger: { info: (message: string, props?: Record<string, unknown>) => void };
}

type Output = Promise<{ dataHandles: { name: string }[] }>;

/** Runs one use case against swamp data and returns what it wrote. */
async function run(
  context: CaptureContext,
  use: (services: Services, store: SwampStore) => Promise<unknown>,
): Output {
  const store = new SwampStore(context);
  const { globalArgs } = context;
  const services = createServices({
    store,
    clock: () => new Date().toISOString(),
    newId: () => crypto.randomUUID(),
    appUrl: globalArgs.appUrl.replace(/\/+$/, ""),
    newSpecKind: globalArgs.newSpecKind,
    quickAgree: {
      maxRisk: globalArgs.quickAgreeMaxRisk,
      perWeek: globalArgs.quickAgreePerWeek,
      pauseAt: globalArgs.quickAgreePauseAt,
    },
    ...(globalArgs.searchRegistry && {
      search: (text: string, ref: string, at: string) =>
        askSearch(
          text,
          ref,
          searchCli.exec,
          globalArgs.search,
          at,
          context.repoDir,
        ),
    }),
  });
  try {
    await use(services, store);
  } catch (e) {
    // Capture's own refusals are worded for people; show them as they are.
    if (e instanceof DomainError) throw new Error(`${e.message} (${e.code})`);
    throw e;
  }
  return { dataHandles: store.handles };
}

/**
 * Runs another of this behavior's methods, as swamp would: its arguments
 * checked by its schema, then its execute.
 */
function runMethod(
  name: string,
  input: Record<string, unknown>,
  context: CaptureContext,
): Output {
  const method = (model.methods as unknown as Record<string, {
    arguments: z.ZodType;
    execute: (args: unknown, context: CaptureContext) => Output;
  }>)[name];
  const parsed = method.arguments.safeParse(input);
  if (!parsed.success) throw new Error(z.prettifyError(parsed.error));
  return method.execute(parsed.data, context);
}

function actingAs(args: { as?: string }, context: CaptureContext): string {
  const who = args.as ?? context.globalArgs.defaultAs;
  if (!who) {
    throw new Error(
      "Say who is acting: pass as=<email>, or set defaultAs on this behavior.",
    );
  }
  return who;
}

/**
 * A method that acts on one request and saves it, logged as `done`, such as
 * "Submitted". `use` may write more data through `context`, adding it to `store`.
 */
function change<A extends { as?: string; id: string }>(
  description: string,
  done: string,
  argumentsSchema: z.ZodType<A>,
  use: (
    services: Services,
    as: string,
    args: A,
    context: CaptureContext,
    store: SwampStore,
  ) => Promise<Stored | { stored: Stored; done?: string }>,
) {
  return {
    description,
    arguments: argumentsSchema,
    execute: (args: A, context: CaptureContext): Output =>
      run(context, async (services, store) => {
        const out = await use(
          services,
          actingAs(args, context),
          args,
          context,
          store,
        );
        const stored = "stored" in out ? out.stored : out;
        // A method may say it changed nothing, such as a retry (#151).
        const said = "stored" in out && out.done ? out.done : done;
        // The revision counts every change to the request; agree takes the
        // spec's version, so the line names the one up for agreement (#124).
        const proposed = stored.request.specifications.find((s) =>
          s.status === "proposed"
        );
        context.logger.info(
          "{done} request #{number} ({id}): now {status}, revision {revision}" +
            (proposed ? "; spec version {spec} is up for agreement" : ""),
          {
            done: said,
            number: stored.number,
            id: stored.request.id,
            status: stored.request.status,
            revision: stored.version,
            spec: proposed?.version,
          },
        );
      }),
  };
}

/** The behavior type: Capture's people and requests, and every use case on them. */
export const model = {
  type: "@puddleworks/capture/requests",
  version: "2026.12.29.1",
  globalArguments: GlobalArgsSchema,
  // Moves existing instances' typeVersion along; the settings are unchanged.
  upgrades: [
    {
      toVersion: "2026.10.27.2",
      description: "Request numbers; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.10.27.3",
      description: "Every change is logged; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.10.27.4",
      description:
        "appUrl defaults to the viewer's port 3002; set values are kept",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.10.27.5",
      description:
        "A reviewer role; agree waits for open questions; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.10.27.6",
      description: "Agent review of the frozen spec; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.10.28.1",
      description: "No settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.10.28.2",
      description: "Snapshot export; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.10.28.3",
      description: "Every spec has a recipe; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.10.28.4",
      description:
        "Agreeing writes the outcome spec; no Exported status; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.10.29.1",
      description:
        "record_build_result; Building and Released statuses; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.04.1",
      description:
        "edit_details works while discussing and is recorded in the history; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.08.1",
      description:
        "start_building marks an agreed request as Building before any build result; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.09.1",
      description:
        "Released with the page's Building text; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.09.2",
      description:
        "revise_specification, transfer_ownership, effects on the spec, a requester on logged requests, and Released needs puddlerouter evidence; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.10.1",
      description:
        "build-result/v2 with the published recipe, record_router_test for the outcome owner, and Released needs both; an outcome owner who is a builder can start building; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.16.1",
      description:
        "Text arguments that aren't JSON, and an import file that isn't JSON, are refused without quoting them; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.24.1",
      description:
        "Stand-in agents: add_person standIn, stand_in_prompt and record_stand_in_turn, and every deciding step refused from a stand-in; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.24.2",
      description:
        "zod 4.6.7, past advisory GHSA-mrhx-c7xc-m3w5; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.25.1",
      description:
        "Released with the app's steps and recent changes; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.27.1",
      description:
        "Swamp serve logins on the people list (principal), carried by snapshots, and app_step, which the Capture app runs as the signed-in person; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.27.2",
      description:
        "standInAgent, so a stand-in agent takes its turn after a step taken in the Capture app; set values are kept and it defaults to blank",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.27.3",
      description:
        "One stand-in turn per request at a time from the Capture app (standInLock, app_stand_in_done); no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.27.4",
      description:
        "Released with the capture-latest-requests recipe workflow; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.01.1",
      description:
        "Asks the Search behavior (setting search, default search) instead of searching the registry itself; searchLabel, searchContentType and searchLicensed are dropped, as they are Search's settings now",
      upgradeAttributes: (old: Record<string, unknown>) => {
        const {
          searchLabel: _l,
          searchContentType: _c,
          searchLicensed: _s,
          ...rest
        } = old;
        return rest;
      },
    },
    {
      toVersion: "2026.12.04.1",
      description:
        "Reads a build result that published several recipes; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.04.2",
      description:
        "standInTurnMinutes: a stand-in's turn from the Capture app has its own timeout, 25 minutes unless set, and holds its request 5 minutes longer; set values are kept. Also releases builderAgentAs and requesterAgentAs: an existing Capture with standInAgent set brings in no stand-in until they are named",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.06.1",
      description:
        "Released with the status recipe workflows (capture-latest-draft-requests, capture-latest-discussing-requests, capture-latest-agreed-requests); no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.06.2",
      description:
        "record_usage and usage data: the model tokens each run spent on a request; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.10.1",
      description:
        "A stand-in turn now stops at the lower of standInTurnMinutes and the agent behavior's own wallTimeoutMs, so an agent set lower than Capture's limit stops sooner. " +
        "record_usage run by hand with no tokens now records nothing and says so, where it used to be refused. " +
        "Also: export_outcome_spec's new out, the app's router and acceptance test forms (testVersion and results), a catch-up counted as seen once its turn is recorded (seen on standInLock), agents that report no tokens, fetch limits on build result URLs, and specs that name no way to build them. " +
        "No setting is added, removed or renamed.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.12.1",
      description:
        "Adds newSpecKind, default recipe, so new requests start as they did; set it to app and a new request starts as a general spec, proposed on its acceptance criteria with no recipe. Existing settings are kept and nothing stored is read differently. " +
        "Also: record_delivery, so with no factory a builder records the version delivered and the outcome owner's acceptance test releases it, each version label used once per request. " +
        "With no Search behavior, registrySearch records setUp false (still ok false), the page leaves the registry out and the log says Search isn't set up. " +
        "record_usage now refuses tokens with no counts, and a replacement by anyone but whoever recorded it; usage records are tied to their run. " +
        "Only a request's owner runs its catch-up. stand-in-seen records are deleted when a request closes, and by app_stand_in while standInAgent is blank. " +
        "Clearer setup messages.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.14.1",
      description:
        "record_build_result on an app spec now refuses a published version already used on the request for a different delivery or build, or tested for one, as record_delivery does; the same result again is still accepted. " +
        "The stand-in workflow records a turn's usage after the turn is recorded or refused, so a stand-in's usage isn't refused for running first. " +
        "The Capture app drops a request's usage read that a refresh overtook, and reads it again. " +
        "No setting is added, removed or renamed.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.18.1",
      description:
        "find_similar lists the requests that may already ask for some text, writing similar-latest (capture-similar/v1); add_requester records one more person or team asking for a request, and the page counts them in 'asked N times'. Requests saved before have no requesters. No setting is added, removed or renamed.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.18.2",
      description:
        "Quick Agree: a person with actsFor takes the outcome owner's submit, agree and withdraw steps with act_for, and reopen undoes its withdrawals. Adds the settings quickAgreeMaxRisk (default off, so nothing is agreed until the owner turns it on), quickAgreePerWeek (100) and quickAgreePauseAt (50); none is removed or renamed.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.18.3",
      description:
        "triage: the weekly triage as the Quick Agree agent, writing triage-latest (capture-triage/v1); with apply=true it withdraws or closes as a duplicate the drafts its rules clear, and reopen undoes either. No setting is added, removed or renamed.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.18.4",
      description:
        "find_similar and the page count the requesters added to a request closed as a repeat on the request it repeats, following a chain of repeats to its end, each source once; a requester added from a sourceRef scores 1. No setting is added, removed or renamed.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.22.1",
      description:
        "run_batch runs a file of actions on requests in one locked run and keeps the last run (batch-latest, capture-batch-run/v1); batch_latest answers from it. get_request and list_requests also give each request's etag, which every change to it raises. No setting is added, removed or renamed.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.24.1",
      description:
        "Quick Agree counts only a verdict by a reviewer other than the agent, " +
        "posted after the version was proposed; " +
        "act_for answers a request of someone the agent doesn't act for as missing; " +
        "the agent can reopen its own withdrawal; " +
        "snapshots keep actsFor (#155). " +
        "remove_requester takes a requester away by sourceRef; " +
        "get_request's view lists requesters; " +
        "add_requester and remove_requester say when they changed nothing; " +
        "a request keeps at most 200 requesters; " +
        "similar-latest says who searched (#151). " +
        "A recipe build can't reuse a label used for something else, " +
        "and a published version is trimmed (#145). " +
        "The weekly triage takes maxClears and refuses steps it can't take (#158), " +
        "and counts a requester once by sourceRef or email (#160). " +
        "Also the versioned read contracts and list_requests' changedSince (#92). " +
        "No setting is added, removed or renamed.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.25.1",
      description:
        "Only the version changed. No setting is added, removed or renamed.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.27.1",
      description:
        "A build result already recorded under its published version may be recorded again with its examples added later and nothing else changed (#166). " +
        "No setting is added, removed or renamed.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.29.1",
      description:
        'count_requests counts the requests the person acting is on, in one stage or in each, exactly and with no limit, and changes no request; ten puddlerouter recipes answer "how many requests are in draft" for each stage and "how many requests are in each stage" (#925). ' +
        "No setting is added, removed or renamed.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
  ],
  resources: {
    request: {
      description:
        "One request and everything on it, with the version count and what was kept from before Capture.",
      schema: z.looseObject({
        id: z.string(),
        number: z.number().int().nullable(),
        title: z.string(),
        status: z.enum(REQUEST_STATUSES),
        outcomeOwnerId: z.string(),
        createdAt: z.string(),
        updatedAt: z.string(),
        version: z.number().int(),
      }),
      lifetime: "infinite" as const,
      garbageCollection: 50,
    },
    person: {
      description:
        "Someone in the people list: who they are and whether they build.",
      schema: z.object({
        userId: z.string(),
        name: z.string(),
        email: z.string(),
        isBuilder: z.boolean(),
        standIn: z.enum(STAND_IN_ROLES).optional(),
        principal: z.string().optional(),
        actsFor: z.string().optional(),
      }),
      lifetime: "infinite" as const,
      garbageCollection: 10,
    },
    signedIn: {
      description:
        "Who in the people list a swamp serve login is, as app_step's whoami found it, so the Capture app can show that person's steps.",
      schema: z.object({
        principal: z.string(),
        userId: z.string(),
        name: z.string(),
        email: z.string(),
        isBuilder: z.boolean(),
      }),
      lifetime: "1d",
      garbageCollection: 1,
    },
    standInNext: {
      description:
        "Whether a stand-in agent takes its turn after a step taken in the Capture app, and who and on what, as app_stand_in found it (stand-in-next-<id>).",
      schema: z.object({
        due: z.boolean(),
        id: z.string(),
        agent: z.string(),
        standInAs: z.string(),
        point: z.string(),
        lock: z.string().default(""),
        // Written before turns had their own timeout: the old default.
        turnTimeoutMs: z.number().int().default(25 * 60_000),
      }),
      lifetime: "1d",
      garbageCollection: 5,
    },
    standInSeen: {
      description:
        "How far the Capture app has followed a request, as the Slack app's thread record does: its status and router test count when last looked at, so a revision or failed router test recorded elsewhere brings in one stand-in turn (stand-in-seen-<id>). Removed when the request closes, and by app_stand_in while standInAgent is blank.",
      schema: z.object({
        requestId: z.string(),
        status: z.string(),
        routerTests: z.number().int(),
      }),
      lifetime: "infinite" as const,
      garbageCollection: 2,
    },
    standInLock: {
      description:
        "Whether a stand-in's turn brought in by the Capture app holds a request, so only one runs at a time, as in Slack (stand-in-lock-<id>). The claim lapses at until: the turn's timeout plus 5 minutes. One saved without until lapses after 30 minutes. seen, on a turn that answers a change recorded elsewhere, is what record_stand_in_turn notes in stand-in-seen-<id> once the turn is recorded.",
      schema: z.object({
        requestId: z.string(),
        held: z.boolean(),
        claim: z.string(),
        since: z.string(),
        until: z.string().optional(),
        seen: z.object({
          requestId: z.string(),
          status: z.string(),
          routerTests: z.number().int(),
        }).optional(),
      }),
      lifetime: "1d",
      garbageCollection: 2,
    },
    usage: {
      description:
        "The model tokens one run spent on a request, by model, as what ran it reported them: an Amp thread, a cli-agent invocation or another source (usage-<id>-<key>). Recording the same source and ref again replaces it.",
      schema: z.looseObject({
        requestId: z.string(),
        source: z.string(),
        ref: z.string(),
        purpose: z.string(),
        models: z.array(z.looseObject({
          model: z.string(),
          input: z.number().int(),
          output: z.number().int(),
          cacheRead: z.number().int().nullable(),
          cacheWrite: z.number().int().nullable(),
        })),
        startedAt: z.string().nullable(),
        spentAt: z.string(),
        recordedBy: z.string(),
        recordedByName: z.string(),
        recordedAt: z.string(),
      }),
      lifetime: "infinite" as const,
      garbageCollection: 2,
    },
    view: {
      description:
        "One request as the person who asked sees it, with what they may do now.",
      schema: SummarySchema.extend({
        format: z.literal("puddleworks.dev/capture-request/v1"),
        viewer: z.string(),
        initialDescription: z.string(),
        currentProcess: z.string(),
        // Written by get_request; optional, as views saved before have none.
        requestedPhrase: z.string().nullable().optional(),
        loggedBy: z.looseObject({}).nullable().optional(),
        registrySearch: z.looseObject({}).nullable().optional(),
        closedReason: z.string().nullable(),
        requesters: z.array(z.looseObject({
          name: z.string(),
          sourceRef: z.string(),
        })).optional(),
        participants: z.array(
          z.looseObject({
            userId: z.string(),
            email: z.string(),
            role: z.enum(ROLES),
          }),
        ),
        specification: z.looseObject({ version: z.number().int() }).nullable(),
        allowedActions: z.array(z.string()),
        specificationEtag: z.string(),
      }),
      lifetime: "infinite" as const,
      garbageCollection: 10,
    },
    requestCount: {
      description:
        "How many requests the person who asked is on are in one stage, or in each, counted exactly with no limit.",
      schema: z.object({
        format: z.literal("puddleworks.dev/capture-request-count/v1"),
        viewer: z.string(),
        scope: z.literal("mine"),
        stage: z.enum(REQUEST_STATUSES).nullable(),
        total: z.number().int().min(0),
        stages: z.array(StageCountSchema),
        nonEmpty: z.array(StageCountSchema),
        countedAt: z.string(),
      }).strict(),
      lifetime: "infinite" as const,
      garbageCollection: 10,
    },
    requestList: {
      description:
        "The requests in one scope and status, as the person who asked sees them.",
      schema: z.object({
        format: z.literal("puddleworks.dev/capture-request-list/v1"),
        viewer: z.string(),
        scope: z.enum(["mine", "available", "shared"]),
        status: z.enum(REQUEST_STATUSES).nullable(),
        changedSince: z.string().nullable(),
        items: z.array(SummarySchema),
        truncated: z.boolean(),
        fetchedAt: z.string(),
      }),
      lifetime: "infinite" as const,
      garbageCollection: 10,
    },
    similar: {
      description:
        "The requests that may already ask for some text, best first, as find_similar found them (similar-latest). A tool reads it before logging, to add a requester instead of a duplicate.",
      schema: z.object({
        format: z.literal("puddleworks.dev/capture-similar/v1"),
        text: z.string(),
        sourceRef: z.string().nullable(),
        matches: z.array(z.object({
          id: z.string(),
          number: z.number().int().nullable(),
          title: z.string(),
          status: z.enum(REQUEST_STATUSES),
          score: z.number(),
          askedBy: z.number().int(),
        })),
        searchedAt: z.string(),
        // Who searched; similar-latest saved before 2026.12.24.1 has none.
        searchedBy: z.string().optional(),
      }),
      lifetime: "infinite" as const,
      garbageCollection: 10,
    },
    triage: {
      description:
        "The week's triage of the drafts the Quick Agree agent acts for, as the triage method planned it (triage-latest): what it cleared or would clear by rule, the ranked shortlist for the owner to decide, the steps picked for them to check, and the message to send them.",
      schema: z.object({
        format: z.literal("puddleworks.dev/capture-triage/v1"),
        applied: z.boolean(),
        actions: z.array(z.object({
          id: z.string(),
          number: z.number().int().nullable(),
          title: z.string(),
          step: z.enum(["close_as_duplicate", "withdraw"]),
          of: z.object({
            id: z.string(),
            number: z.number().int().nullable(),
          }).optional(),
          rule: z.string(),
        })),
        refused: z.array(z.object({ id: z.string(), reason: z.string() })),
        shortlist: z.array(z.object({
          id: z.string(),
          number: z.number().int().nullable(),
          title: z.string(),
          asked: z.number().int(),
          swampability: z.number().nullable(),
          ageDays: z.number().int(),
          suggestion: z.enum(["submit", "leave"]),
        })),
        spotChecks: z.array(z.string()),
        remaining: z.number().int(),
        message: z.string(),
        ranAt: z.string(),
      }),
      lifetime: "infinite" as const,
      garbageCollection: 10,
    },
    batchRun: {
      description:
        "The last batch run_batch ran (batch-latest): who ran it and when, each action with its outcome and why, and each request's state before, expected and read back after. A request the person can't read is kept only as the file names it. No finish time means it is still running, or was stopped part-way.",
      schema: z.object({
        format: z.literal("puddleworks.dev/capture-batch-run/v1"),
        batch: z.string(),
        ranAs: z.string(),
        startedAt: z.string(),
        finishedAt: z.string().nullable(),
        stopped: z.string().nullable(),
        counts: z.object({
          done: z.number().int(),
          skipped: z.number().int(),
          failed: z.number().int(),
          notRun: z.number().int(),
        }),
        actions: z.array(z.object({
          position: z.number().int(),
          request: z.string(),
          id: z.string().nullable(),
          number: z.number().int().nullable(),
          title: z.string().nullable(),
          action: z.enum(BATCH_ACTIONS),
          outcome: z.enum(BATCH_OUTCOMES),
          reason: z.string().nullable(),
        })),
        requests: z.array(z.object({
          request: z.string(),
          id: z.string().nullable(),
          number: z.number().int().nullable(),
          title: z.string().nullable(),
          before: z.enum(REQUEST_STATUSES).nullable(),
          expected: z.enum(EXPECTED_STATES),
          actual: z.enum(REQUEST_STATUSES).nullable(),
        })),
      }),
      lifetime: "infinite" as const,
      garbageCollection: 10,
    },
    batchAnswer: {
      description:
        "What batch_latest answers about the last batch run, a line each (batch-answer-run, batch-answer-failures); none when no run was recorded.",
      schema: z.object({
        show: z.enum(BATCH_ANSWERS),
        items: z.array(z.object({ text: z.string() })),
        answeredAt: z.string(),
      }),
      lifetime: "1d",
      garbageCollection: 3,
    },
    reviewPrompt: {
      description:
        "What a reviewer is asked about the specification up for agreement, and which version it is.",
      schema: z.object({
        requestId: z.string(),
        number: z.number().int().nullable(),
        version: z.number().int(),
        prompt: z.string(),
      }),
      lifetime: "infinite" as const,
      garbageCollection: 10,
    },
    standInPrompt: {
      description:
        "What a stand-in agent is asked on its turn, and about which discussion point.",
      schema: z.object({
        requestId: z.string(),
        number: z.number().int().nullable(),
        standIn: z.enum(STAND_IN_ROLES),
        point: z.enum(DISCUSSION_POINTS),
        prompt: z.string(),
      }),
      lifetime: "infinite" as const,
      garbageCollection: 10,
    },
    outcomeSpec: {
      description:
        "The outcome-spec/v1 document, written on agreeing and on each export.",
      schema: OutcomeSpecSchema,
      lifetime: "infinite" as const,
      garbageCollection: 10,
    },
    outcomeSpecMarkdown: {
      description: "An exported outcome spec as Markdown.",
      schema: z.object({
        requestId: z.string(),
        format: z.literal("markdown"),
        markdown: z.string(),
        exportedAt: z.string(),
      }),
      lifetime: "infinite" as const,
      garbageCollection: 10,
    },
    exportResult: {
      description: "Where the last snapshot export wrote, and how much.",
      schema: z.object({
        path: z.string(),
        people: z.number().int(),
        requests: z.number().int(),
        exportedAt: z.string(),
      }),
      lifetime: "infinite" as const,
      garbageCollection: 10,
    },
    importResult: {
      description:
        "What the last import brought in and what it found already here.",
      schema: z.object({
        path: z.string(),
        snapshotExportedAt: z.string(),
        peopleAdded: z.number().int(),
        peopleSkipped: z.number().int(),
        loginsCarried: z.number().int(),
        loginsDropped: z.number().int(),
        requestsAdded: z.number().int(),
        requestsSkipped: z.number().int(),
        requestsNumbered: z.number().int(),
        importedAt: z.string(),
      }),
      lifetime: "infinite" as const,
      garbageCollection: 10,
    },
  },
  methods: {
    add_person: {
      description:
        "Add someone to the people list, so they can act and be invited.",
      arguments: z.object({
        email: z.email().describe(
          "Their email; it is who they are in Capture.",
        ),
        name: z.string().trim().min(1).max(200).describe(
          "Their name, as others will see it.",
        ),
        builder: flag.default(false).describe(
          "Whether they are one of the builders.",
        ),
        standIn: z.enum(STAND_IN_ROLES).optional().describe(
          "Marks a stand-in agent, not a person: requester or builder. It takes that role when one person holds both, and may only talk, draft and propose.",
        ),
        principal: principal.optional().describe(
          "Their swamp serve login, such as user:alice, so the Capture app acts as them when they sign in. One person each; never a stand-in.",
        ),
        actsFor: z.email().optional().describe(
          "Makes them a Quick Agree agent for this person: it may submit, agree (within the quickAgree settings) and withdraw that person's requests for them with act_for.",
        ),
      }),
      execute: (
        args: {
          email: string;
          name: string;
          builder: boolean;
          standIn?: (typeof STAND_IN_ROLES)[number];
          principal?: string;
          actsFor?: string;
        },
        context: CaptureContext,
      ) =>
        run(context, async (services) => {
          const person = await services.addPerson(args);
          context.logger.info(
            person.principal
              ? "Added {name} <{email}>; swamp login: {principal}"
              : "Added {name} <{email}>",
            { ...person },
          );
        }),
    },
    update_person: {
      description:
        "Change someone's name or whether they build. Requests keep the name they joined with.",
      arguments: z.object({
        email: z.email().describe("Their email."),
        name: z.string().trim().min(1).max(200).optional().describe(
          "Their new name.",
        ),
        builder: flag.optional().describe(
          "Whether they are one of the builders.",
        ),
        principal: principal.or(z.literal("")).optional().describe(
          "Their swamp serve login, such as user:alice, so the Capture app acts as them when they sign in. Blank takes it away.",
        ),
        actsFor: z.union([z.literal(""), z.email()]).optional().describe(
          "The person they act for with Quick Agree. Blank stops them acting for anyone.",
        ),
      }),
      execute: (
        args: {
          email: string;
          name?: string;
          builder?: boolean;
          principal?: string;
          actsFor?: string;
        },
        context: CaptureContext,
      ) =>
        run(context, async (services) => {
          const person = await services.updatePerson(args);
          context.logger.info(
            args.principal === undefined
              ? "Updated {name} <{email}>; builder: {isBuilder}"
              : "Updated {name} <{email}>; builder: {isBuilder}; swamp login: {login}",
            { ...person, login: person.principal ?? "none" },
          );
        }),
    },

    create_request: {
      description:
        "Log a request as a draft owned by the person acting, or by requester when a program logs it for the person who asked. Pass idempotencyKey so a retry gives back the same request.",
      arguments: z.object({
        as,
        title: z.string().min(1).max(200).describe(
          "A short name for the request.",
        ),
        description: z.string().max(20_000).describe(
          "What is wanted, in the requester's words.",
        ),
        currentProcess: z.string().max(20_000).default("").describe(
          "How it is done today, if at all.",
        ),
        phrase: z.string().max(500).default("").describe(
          "The turn a router couldn't answer. It becomes the requested phrase: the first example of the draft spec's recipe, which must stay as asked. Blank for none.",
        ),
        candidateExtensions: jsonOr(
          z.array(z.string().min(1).max(200)).max(50),
        ).default([]).describe(
          "Extensions a router's search found that may do most of the work, as a list or JSON text. They start the draft spec's recipe, ahead of what Capture's own registry search finds.",
        ),
        change: jsonOr(ChangeSchema).optional().describe(
          "Whether building it makes a new extension or updates a published one: {kind: new} or {kind: update, extension: @puddleworks/<name>}, as an object or JSON text. It starts the draft spec's change. Leave it out when it isn't known; that is never taken as new.",
        ),
        idempotencyKey: z.string().min(1).max(200).optional().describe(
          "The same key from the same person always gives the same request, so a retry never makes a second one.",
        ),
        requester: z.union([z.literal(""), z.email()]).default("").describe(
          "The email of the person who asked, who must be in the people list. They own the request, and it records that the person acting logged it for them. Blank: the person acting owns it.",
        ),
      }),
      execute: (
        args: {
          as?: string;
          title: string;
          description: string;
          currentProcess: string;
          phrase: string;
          candidateExtensions: string[];
          change?: Change;
          idempotencyKey?: string;
          requester: string;
        },
        context: CaptureContext,
      ) =>
        run(context, async (services, store) => {
          const { stored, created } = await services.create(
            actingAs(args, context),
            {
              title: args.title,
              initialDescription: args.description,
              currentProcess: args.currentProcess,
              phrase: args.phrase,
              candidateExtensions: args.candidateExtensions,
              ...(args.change && { change: args.change }),
            },
            args.idempotencyKey,
            args.requester || undefined,
          );
          // A retry changes nothing, but writes the request again so swamp
          // gets a real handle for it: a step reading the output sees the
          // request it made the first time. Numbering it may have written it
          // already, and then that write's handle is the one.
          if (!created && !store.wrote(stored.request.id)) {
            await store.saveRequest(stored);
          }
          context.logger.info(
            created
              ? "Logged request #{number} ({id}): {title}"
              : "Already logged as request #{number} ({id}): {title}",
            {
              number: stored.number,
              id: stored.request.id,
              title: stored.request.title,
            },
          );
          const search = created ? stored.request.registrySearch : undefined;
          if (search) {
            // Worded as the request page words it.
            context.logger.info(
              search.hint
                ? "Search for {query}: {suggestion}. {reason}"
                : search.setUp === false
                ? "Search isn't set up: there is no {behavior} behavior here, so it wasn't asked. Set searchRegistry to false to stop asking."
                : search.ok
                ? "Search for {query} found nothing to go on: it failed, isn't installed, or there were no words to search for."
                : "Search couldn't be asked or couldn't search for {query}: it isn't installed, failed, took too long, or there were no words to search for.",
              {
                query: JSON.stringify(search.query),
                behavior: context.globalArgs.search,
                suggestion: search.hint?.suggestion ?? "",
                reason: search.hint?.reason ?? "",
              },
            );
          }
        }),
    },
    get_request: {
      description: "Read one request as the person acting sees it.",
      arguments: withId,
      execute: (args: { as?: string; id: string }, context: CaptureContext) =>
        run(context, async (services, store) => {
          const who = actingAs(args, context);
          const person = await services.actor(who);
          const stored = await services.get(who, args.id);
          const { request } = stored;
          store.add(
            await context.writeResource("view", `view-${request.id}`, {
              format: "puddleworks.dev/capture-request/v1",
              viewer: person.email,
              ...toRequestView(stored, person),
              etag: requestEtag(stored),
            }),
          );
          context.logger.info("Read request #{number} ({id}): {status}", {
            number: stored.number,
            id: request.id,
            status: request.status,
          });
        }),
    },
    list_requests: {
      description:
        "List the requests the person acting is on, or, for a builder, the open ones they could join, or every request but drafts with each one's people (shared, what a Reservoir sender sends).",
      arguments: z.object({
        as,
        scope: z.enum(["mine", "available", "shared"]).default("mine")
          .describe(
            "mine: requests the person is on. available: open requests a builder could join. shared: every request but drafts, each with its people and their roles; builders only.",
          ),
        status: z.enum(REQUEST_STATUSES).optional().describe(
          "Only requests in this state.",
        ),
        changedSince: z.iso.datetime({ offset: true }).optional().describe(
          "Only requests updated strictly after this RFC 3339 time, with Z or an offset. Applied before max; omitted: no time filter.",
        ),
        max: z.coerce.number().int().min(1).max(1000).default(500).describe(
          "Stop after this many requests.",
        ),
      }),
      execute: (
        args: {
          as?: string;
          scope: "mine" | "available" | "shared";
          status?: (typeof REQUEST_STATUSES)[number];
          changedSince?: string;
          max: number;
        },
        context: CaptureContext,
      ) =>
        run(context, async (services, store) => {
          const who = actingAs(args, context);
          const person = await services.actor(who);
          const { items, truncated } = await services.list(who, args);
          store.add(
            await context.writeResource(
              "requestList",
              `requests-${args.scope}-${args.status ?? "all"}`,
              {
                format: "puddleworks.dev/capture-request-list/v1",
                viewer: person.email,
                scope: args.scope,
                status: args.status ?? null,
                changedSince: args.changedSince ?? null,
                items: items.map((s) => ({
                  ...toSummary(s, person),
                  etag: requestEtag(s),
                  ...(args.scope === "shared" && {
                    people: peopleOf(s.request),
                  }),
                })),
                truncated,
                fetchedAt: new Date().toISOString(),
              },
            ),
          );
          context.logger.info("Found {count} {scope} requests{more}", {
            count: items.length,
            scope: args.scope,
            more: truncated ? " (more were left out; raise max)" : "",
          });
        }),
    },
    count_requests: {
      description:
        "Count the requests the person acting is on, in one stage or in each, exactly and with no limit. Changes no request; writes request-count-<stage>, or request-count-all.",
      arguments: z.object({
        as,
        stage: z.enum(REQUEST_STATUSES).optional().describe(
          "Only this stage. Omitted: every stage, with 0 for a stage with none.",
        ),
      }),
      execute: (
        args: { as?: string; stage?: (typeof REQUEST_STATUSES)[number] },
        context: CaptureContext,
      ) =>
        run(context, async (services, store) => {
          const who = actingAs(args, context);
          const person = await services.actor(who);
          const count = await services.count(who, args.stage);
          store.add(
            await context.writeResource(
              "requestCount",
              `request-count-${args.stage ?? "all"}`,
              {
                format: "puddleworks.dev/capture-request-count/v1",
                viewer: person.email,
                scope: "mine",
                ...count,
                countedAt: new Date().toISOString(),
              },
            ),
          );
          context.logger.info("Counted {total} {noun} in {where}", {
            total: count.total,
            noun: count.total === 1 ? "request" : "requests",
            where: args.stage === undefined
              ? "every stage"
              : STAGE_NAMES[args.stage],
          });
        }),
    },
    join_request: change(
      "Join an open request as a builder. The person acting must be a builder.",
      "Joined",
      withId,
      (s, who, a) => s.join(who, a.id),
    ),

    edit_details: change(
      "Change a request's title, description or current process while it is a draft or being discussed. Only its outcome owner can; once submitted, each change shows in its history.",
      "Edited the details of",
      withId.extend({
        title: z.string().min(1).max(200).optional().describe("The new title."),
        description: z.string().max(20_000).optional().describe(
          "The new description.",
        ),
        currentProcess: z.string().max(20_000).optional().describe(
          "The new current process.",
        ),
      }),
      (s, who, a) =>
        s.editDetails(who, a.id, {
          ...(a.title !== undefined && { title: a.title }),
          ...(a.description !== undefined &&
            { initialDescription: a.description }),
          ...(a.currentProcess !== undefined &&
            { currentProcess: a.currentProcess }),
        }),
    ),
    submit: change(
      "Submit a draft, so builders can see it and discussion starts.",
      "Submitted",
      withId,
      (s, who, a) => s.submit(who, a.id),
    ),
    propose: change(
      "Propose the current specification for agreement. It must have no problems left.",
      "Proposed",
      withId,
      (s, who, a) => s.propose(who, a.id),
    ),
    request_changes: change(
      "Send a proposed specification back for changes. The outcome owner, a builder or a reviewer can.",
      "Asked for changes to",
      withId.extend({ note: reason("What should change.") }),
      (s, who, a) => s.requestChanges(who, a.id, a.note),
    ),
    agree: change(
      "Agree to the proposed specification version. Only the outcome owner can. Agreeing is the hand-off: it writes the outcome-spec/v1 document for the builder (outcome-spec-<id>).",
      "Agreed to",
      withId.extend({
        version: z.coerce.number().int().min(1).describe(
          "The specification version being agreed to, as propose names it (spec version N is up for agreement); not the request's revision.",
        ),
      }),
      async (s, who, a, context, store) => {
        const { stored, document } = await s.agree(who, a.id, a.version);
        store.add(
          await context.writeResource(
            "outcomeSpec",
            `outcome-spec-${stored.request.id}`,
            { ...document },
          ),
        );
        return stored;
      },
    ),
    transfer_ownership: change(
      "Hand a request to someone else in the people list as its outcome owner, such as the person who asked for a request a bot logged. Only the outcome owner can, while the request is open or a draft. The old owner stays on as an observer, and the change shows in the history.",
      "Handed over",
      withId.extend({
        to: z.email().describe("Who becomes the outcome owner."),
      }),
      (s, who, a) => s.transferOwnership(who, a.id, a.to),
    ),
    revise: change(
      "Start a new specification version after agreement.",
      "Started a new version of",
      withId,
      (s, who, a) => s.revise(who, a.id),
    ),
    start_building: change(
      "Mark an agreed request as Building, when work on it starts and before any build result. Only a builder can: one on the request, or its outcome owner when the people list marks them a builder. Build results recorded after that keep it Building until one is released. Refused while the agreed spec has no recipe examples, as nothing built from it could be released: revise it to add a recipe first.",
      "Started building",
      withId,
      (s, who, a) => s.startBuilding(who, a.id),
    ),
    record_router_test: change(
      "Record sending the agreed example phrases through puddlerouter on your own desk, with the current build's published version installed. Only the outcome owner can. Each test replaces your last one for that version; the request is released once every phrase was answered and nothing else stops it.",
      "Recorded a puddlerouter test of",
      withId.extend({
        version: z.string().trim().min(1).max(100).describe(
          "The extension version installed when the phrases went through.",
        ),
        results: z.preprocess(
          // Text that isn't JSON is left as text, so it fails as not a list.
          (v) => {
            if (typeof v !== "string") return v;
            try {
              return JSON.parse(v);
            } catch {
              return v;
            }
          },
          z.array(z.object({
            phrase: z.string().trim().min(1).max(500).describe(
              "An agreed example phrase, as written.",
            ),
            outcome: z.enum(ROUTER_TEST_OUTCOMES).describe(
              "answered; answered-after-yes for a write recipe that asked for a yes, then ran; or not-answered when it went to Claude or no recipe answered.",
            ),
            note: z.string().max(2_000).optional().describe(
              "What happened, such as what came back instead.",
            ),
          })).min(1).max(50),
        ).describe("One entry per phrase sent, as an array or JSON text."),
      }),
      async (s, who, a, context, store) => {
        const stored = await s.recordRouterTest(who, a.id, {
          version: a.version,
          results: a.results,
        });
        // The same test again saves nothing; write it so a step reading the
        // output still gets the request, as record_build_result does.
        if (!store.wrote(stored.request.id)) await store.saveRequest(stored);
        const current = currentBuild(stored.request);
        if (stored.request.status !== "released" && current) {
          context.logger.info("Not released yet: {problems}", {
            problems: releaseProblems(stored.request, current).join(" "),
          });
        }
        return stored;
      },
    ),
    record_acceptance_test: change(
      "Record trying an app spec's published version against each agreed acceptance criterion, as record_router_test does for a recipe. Only the outcome owner can. Each test replaces your last one for that version; the request is released once every criterion passed.",
      "Recorded an acceptance test of",
      withId.extend({
        version: z.string().trim().min(1).max(100).describe(
          "The version you tried: the one the build published, or the one recorded with record_delivery.",
        ),
        results: jsonOr(
          z.array(z.object({
            criterionId: z.string().trim().min(1).max(40).describe(
              "An agreed acceptance criterion's id, such as AC1.",
            ),
            outcome: z.enum(ACCEPTANCE_TEST_OUTCOMES).describe(
              "passed or failed.",
            ),
            note: z.string().max(2_000).optional().describe(
              "What happened, such as what you saw instead.",
            ),
          })).min(1).max(100),
        ).describe("One entry per criterion tried, as an array or JSON text."),
      }),
      async (s, who, a, context, store) => {
        const stored = await s.recordAcceptanceTest(who, a.id, {
          version: a.version,
          results: a.results,
        });
        // The same test again saves nothing; write it so a step reading the
        // output still gets the request, as record_router_test does.
        if (!store.wrote(stored.request.id)) await store.saveRequest(stored);
        const current = currentBuild(stored.request);
        if (stored.request.status !== "released" && current) {
          context.logger.info("Not released yet: {problems}", {
            problems: releaseProblems(stored.request, current).join(" "),
          });
        }
        return stored;
      },
    ),
    record_delivery: change(
      "With no factory, record the version of an agreed general (app) spec you delivered, so the outcome owner can try it: a version label, with an optional link and note. Builders can, and the outcome owner when the people list marks them a builder. It moves the request to building, and the outcome owner's record_acceptance_test of that version releases it. A recipe spec is refused: record a build result for it.",
      "Recorded a delivery of",
      withId.extend({
        version: z.string().trim().min(1).max(100).describe(
          "What was delivered, as the outcome owner will name it when testing, such as 1.4 or 2026-12-12.",
        ),
        link: z.preprocess(
          (v) => (v === "" ? undefined : v),
          z.url({ protocol: /^https$/ }).max(2_000).optional(),
        ).describe(
          "Where to see it, such as a pull request or the deployed page: an https link. Optional.",
        ),
        note: reason(
          "Anything the outcome owner should know before trying it.",
        ),
      }),
      (s, who, a) =>
        s.recordDelivery(who, a.id, {
          version: a.version,
          ...(a.link && { link: a.link }),
          note: a.note,
        }),
    ),
    withdraw: change(
      "Withdraw a request. Only its outcome owner can.",
      "Withdrew",
      withId.extend({ reason: reason("Why it is withdrawn.") }),
      (s, who, a) => s.withdraw(who, a.id, a.reason),
    ),
    decline: change(
      "Decline a request as a builder.",
      "Declined",
      withId.extend({
        reason: z.string().trim().min(1).max(2_000).describe(
          "Why it is declined.",
        ),
      }),
      (s, who, a) => s.decline(who, a.id, a.reason),
    ),
    close_as_duplicate: change(
      "Close a request that repeats another, such as a need a tool logged again. Its outcome owner or a builder can, while it is a draft or still open. The other request must not be closed, and counts it as asked again.",
      "Closed as a duplicate",
      withId.extend({
        of: z.string().trim().min(1).describe(
          "The request this one repeats: its number (12 or #12) or its id.",
        ),
      }),
      (s, who, a) => s.closeAsDuplicate(who, a.id, a.of),
    ),
    find_similar: {
      description:
        "Find the requests that may already ask for some text, by the words of their titles and phrases, every status included; a duplicate counts for the request it repeats. A request logged with the same sourceRef matches with score 1. Writes similar-latest. A builder searches every request, anyone else the ones they can read. Changes nothing.",
      arguments: z.object({
        as,
        text: z.string().trim().min(1).max(2_000).describe(
          "What is asked for, such as a title or a need.",
        ),
        sourceRef: z.string().trim().max(500).default("").describe(
          "Where the ask was found, as create_request's idempotencyKey gives it. Blank: none.",
        ),
        max: z.coerce.number().int().min(1).max(20).default(5).describe(
          "The most matches to give.",
        ),
      }),
      execute: (
        args: { as?: string; text: string; sourceRef: string; max: number },
        context: CaptureContext,
      ) =>
        run(context, async (services, store) => {
          const { matches, searchedAt, searchedBy } = await services.similar(
            actingAs(args, context),
            args.text,
            {
              max: args.max,
              ...(args.sourceRef && { sourceRef: args.sourceRef }),
            },
          );
          store.add(
            await context.writeResource("similar", "similar-latest", {
              format: "puddleworks.dev/capture-similar/v1",
              text: args.text,
              sourceRef: args.sourceRef || null,
              matches,
              searchedAt,
              searchedBy,
            }),
          );
          context.logger.info(
            matches.length
              ? "Found {count} similar requests; the closest is #{number} ({score})"
              : "Found no similar request",
            {
              count: matches.length,
              number: matches[0]?.number,
              score: matches[0]?.score,
            },
          );
        }),
    },
    add_requester: change(
      "Record that someone else asked for what a request asks for, so the need gathers its requesters instead of being logged again. Its outcome owner or a builder can, on any request but a duplicate. They need not be in the people list. The same sourceRef or email again changes nothing.",
      "Added a requester to",
      withId.extend({
        name: z.string().trim().min(1).max(200).describe(
          "Who asked: a person or a team.",
        ),
        email: z.union([z.literal(""), z.email()]).default("").describe(
          "Their email, if known. Blank: none.",
        ),
        sourceRef: z.string().trim().min(1).max(500).describe(
          "Where the ask was found, such as harvester:<call id>. Unique on a request.",
        ),
        note: z.string().max(2_000).default("").describe(
          "What they said, in their words.",
        ),
      }),
      async (s, who, a) => {
        const { stored, changed } = await s.addRequester(who, a.id, {
          name: a.name,
          sourceRef: a.sourceRef,
          note: a.note,
          ...(a.email && { email: a.email }),
        });
        return {
          stored,
          ...(!changed && { done: "Already had that requester on" }),
        };
      },
    ),
    remove_requester: change(
      "Take away a requester added with add_requester, such as a wrong match, so they no longer count as asking. Its outcome owner or a builder can, on any request. One not there changes nothing.",
      "Removed a requester from",
      withId.extend({
        sourceRef: z.string().trim().min(1).max(500).describe(
          "The sourceRef the requester was added with.",
        ),
      }),
      async (s, who, a) => {
        const { stored, changed } = await s.removeRequester(
          who,
          a.id,
          a.sourceRef,
        );
        return {
          stored,
          ...(!changed && { done: "Had no such requester on" }),
        };
      },
    ),

    act_for: change(
      "Quick Agree: an agent with actsFor set takes one of the outcome owner's steps for them: submit a draft, agree the proposed spec, or withdraw. It is recorded as the agent's, for the owner, with the rule it followed. Agreeing is refused above quickAgreeMaxRisk, beyond quickAgreePerWeek in 7 days, while quickAgreePauseAt or more agreed requests wait to be built, and unless a reviewer passed the version up for agreement. Agreeing writes the outcome spec, as agree does.",
      "Took a step for the owner on",
      withId.extend({
        step: z.enum(["submit", "agree", "withdraw"]).describe(
          "The owner's step to take.",
        ),
        rule: z.string().trim().min(1).max(500).describe(
          "Which Quick Agree rule this follows, such as 'repeat of #12' or '5 sessions, low risk, review passed'. It shows on the request's history.",
        ),
        version: z.coerce.number().int().min(1).optional().describe(
          "With agree: the spec version to agree. Left out: the one up for agreement.",
        ),
      }),
      async (s, who, a, context, store) => {
        const { stored, document } = await s.onBehalf(
          who,
          a.id,
          a.step,
          a.rule,
          a.version,
        );
        if (document) {
          store.add(
            await context.writeResource(
              "outcomeSpec",
              `outcome-spec-${stored.request.id}`,
              { ...document },
            ),
          );
        }
        return stored;
      },
    ),
    triage: {
      description:
        "The weekly triage, run as the Quick Agree agent (a person with actsFor set). Plans which of the drafts it acts for to clear by rule: a one-off command, an extension already published, a repeat of another request (score sameScore or more), or untouched for ageOutDays with nobody else asking; and ranks the rest by how many asked, Dredge's score and age, for a shortlist the owner decides. " +
        "With apply=true it takes each step as act_for does, recorded as Quick Agree's with its rule; reopen undoes one. apply=false, the default, changes nothing. Writes triage-latest, with the message for the owner.",
      arguments: z.object({
        as,
        apply: flag.default(false).describe(
          "true: take the steps. false: only plan them.",
        ),
        published: z.array(z.string().trim().min(1).max(200)).max(5_000)
          .default([]).describe(
            "Extensions already published, such as @puddleworks/branch-check; a draft naming one is withdrawn.",
          ),
        shortlist: z.coerce.number().int().min(1).max(100).default(20)
          .describe("How many drafts the owner's shortlist holds."),
        ageOutDays: z.coerce.number().int().min(14).max(365).default(60)
          .describe(
            "Days a draft nobody else asked for may sit untouched before it is withdrawn.",
          ),
        sameScore: z.coerce.number().min(0.5).max(1).default(0.8).describe(
          "How alike two titles must be to count as a repeat.",
        ),
        maxClears: z.coerce.number().int().min(1).max(500).default(50)
          .describe(
            "The most drafts one run clears; the rest stay on the shortlist.",
          ),
      }),
      execute: (
        args: {
          as?: string;
          apply: boolean;
          published: string[];
          shortlist: number;
          ageOutDays: number;
          sameScore: number;
          maxClears: number;
        },
        context: CaptureContext,
      ) =>
        run(context, async (services, store) => {
          const { plan, refused } = await services.triage(
            actingAs(args, context),
            {
              published: args.published,
              shortlist: args.shortlist,
              ageOutDays: args.ageOutDays,
              sameScore: args.sameScore,
              maxClears: args.maxClears,
            },
            args.apply,
          );
          store.add(
            await context.writeResource("triage", "triage-latest", {
              format: "puddleworks.dev/capture-triage/v1",
              applied: args.apply,
              ...plan,
              refused,
              message: triageMessage(plan, args.apply, refused),
              ranAt: new Date().toISOString(),
            }),
          );
          context.logger.info(
            "Triage {mode}: {actions} steps, {refused} refused, {shortlist} on the shortlist",
            {
              mode: args.apply ? "applied" : "planned",
              actions: plan.actions.length,
              refused: refused.length,
              shortlist: plan.shortlist.length,
            },
          );
        }),
    },
    run_batch: {
      description:
        "Run a file of actions on requests, in order, in one run, so nothing else changes Capture until it ends: edit_specification, revise_specification, propose, submit, withdraw, join_request, edit_details, close_as_duplicate and request_changes, each by the rules of the method it is named after. " +
        "The file and every spec file it names are checked first; any problem refuses the lot. An action whose etag no longer matches, or that doesn't fit the request's state, is skipped, and the rest go on; actions already done stay done. " +
        "It never agrees, builds, declines or deletes. Writes batch-latest: each action's outcome, and each request's expected and actual state.",
      arguments: z.object({
        as: z.email().describe(
          "The email of the person acting, always given: a batch never falls back to defaultAs.",
        ),
        batch: z.string().trim().min(1).max(1_000).describe(
          'The batch file, relative to the repository: {"actions": [{"request": 12, "action": "propose", "etag": "r7"}, …]}, up to 500. The other keys of an action are its method\'s arguments; specification and outcomeSpec are JSON files, relative to the batch file.',
        ),
      }),
      execute: (
        args: { as: string; batch: string },
        context: CaptureContext,
      ) =>
        run(context, async (services, store) => {
          const person = await services.actor(args.as);
          const file = await readBatchFile(args.batch, context.repoDir);
          let last: { name: string } | undefined;
          const save = async (record: BatchRun) => {
            last = await context.writeResource("batchRun", "batch-latest", {
              ...record,
            });
          };
          const { counts, requests } = await runBatch(file, {
            services,
            person,
            requests: await store.allRequests(),
            save,
            // A store of its own, so it reads what swamp holds.
            readBack: (id) => new SwampStore(context).getRequest(id),
            clock: () => new Date().toISOString(),
          });
          store.add(last!);
          context.logger.info(
            "Batch {batch}: {done} done, {skipped} skipped, {failed} failed; {off} of {requests} requests not in the expected state",
            {
              batch: file.name,
              ...counts,
              off: requests.filter((r) => r.actual !== r.expected).length,
              requests: requests.length,
            },
          );
        }),
    },
    batch_latest: {
      description:
        "Answer about the last batch run_batch ran, from its stored record alone: when it was, its counts and each request not in its expected state (show=run), or each action that failed, was skipped or didn't run, and why (show=failures). Changes no request. The capture triage recipes call this.",
      // Answers while a batch is running: a read doesn't wait for the lock.
      kind: "read" as const,
      arguments: z.object({
        show: z.enum(BATCH_ANSWERS).default("run").describe(
          "run: the run and the requests not as expected. failures: what wasn't done, and why.",
        ),
      }),
      execute: async (
        args: { show: BatchAnswer },
        context: CaptureContext,
      ): Output => {
        const last = await context.readResource("batch-latest");
        const lines = last
          ? batchAnswer(last as unknown as BatchRun, args.show)
          : [];
        const handle = await context.writeResource(
          "batchAnswer",
          `batch-answer-${args.show}`,
          {
            show: args.show,
            items: lines.map((text) => ({ text })),
            answeredAt: new Date().toISOString(),
          },
        );
        context.logger.info("{answer}", {
          answer: lines[0] ?? "No capture triage run has been recorded yet.",
        });
        return { dataHandles: [handle] };
      },
    },
    reopen: change(
      "Undo a withdrawal or duplicate closing Quick Agree made, back to the step the request was at. Its outcome owner, or the agent that withdrew it, can. A request a person closed stays closed.",
      "Reopened",
      withId,
      (s, who, a) => s.reopen(who, a.id),
    ),

    invite: change(
      "Invite someone in the people list onto a request, as a builder, an observer or a reviewer.",
      "Invited someone onto",
      withId.extend({
        email: z.email().describe("Who to invite."),
        role: z.enum(["builder", "observer", "reviewer"]).describe(
          "What they will be on the request.",
        ),
      }),
      (s, who, a) => s.invite(who, a.id, { email: a.email, role: a.role }),
    ),
    remove_participant: change(
      "Take someone off a request, by the email they joined with.",
      "Took someone off",
      withId.extend({ email: z.email().describe("Who to take off.") }),
      (s, who, a) => s.removeParticipant(who, a.id, a.email),
    ),

    post_message: change(
      "Post a comment, question or decision on a request.",
      "Posted a message on",
      withId.extend({
        kind: z.enum(["comment", "question", "decision"]).default("comment")
          .describe("What sort of message it is."),
        body: z.string().trim().min(1).max(20_000).describe("What it says."),
      }),
      (s, who, a) => s.postMessage(who, a.id, { kind: a.kind, body: a.body }),
    ),
    resolve_question: change(
      "Mark a question answered, optionally by the message that answered it.",
      "Resolved a question on",
      withId.extend({
        questionId: z.string().min(1).describe("The question's message id."),
        resolutionMessageId: z.string().min(1).optional().describe(
          "The message that answered it.",
        ),
      }),
      (s, who, a) =>
        s.resolveQuestion(
          who,
          a.id,
          a.questionId,
          a.resolutionMessageId ?? null,
        ),
    ),

    edit_specification: change(
      "Write the specification's current version. Builders can.",
      "Wrote the specification of",
      withId.extend({
        specification: jsonOr(
          SpecificationContentSchema,
        ).describe(
          "problemStatement, desiredOutcome, scope {in, out}, constraints, " +
            "assumptions, acceptanceCriteria [{id, text}] and recipe {examples " +
            "[{phrase, answer}], pieces [{name, shape: int, repo or word}], " +
            "whenEmpty, candidateExtensions} and effects {kind: read or write, " +
            "changes: what it changes, needed for write}, change {kind: new, or " +
            "update with extension: the @puddleworks/<name> it updates}, kind: " +
            "recipe (the default) or app, and risk (low, medium or high) with " +
            "complexity (small or large); medium or high risk also needs security " +
            "[..], approvers [..], environment and operationalExpectations [..]. " +
            "As an object or JSON text. An app spec needs no recipe and is released " +
            "on the outcome owner's acceptance test (record_acceptance_test) instead " +
            "of a router test. Leave kind, recipe, effects, change, risk, complexity " +
            "or those four out to keep the ones there; a spec with no effects counts " +
            "as write. A requested phrase must stay a recipe spec's first example.",
        ),
        basedOnMessageIds: z.array(z.string()).default([]).describe(
          "The messages it draws on.",
        ),
        ifMatch: z.string().optional().describe(
          "The specificationEtag from get_request. If the specification has changed since, the edit is refused.",
        ),
      }),
      (s, who, a) =>
        s.editSpecification(
          who,
          a.id,
          { content: a.specification, basedOnMessageIds: a.basedOnMessageIds },
          a.ifMatch ?? null,
        ),
    ),

    revise_specification: change(
      "Upload a revised specification, with why it changed, and propose it for the outcome owner to agree, in one step. The outcome owner or a builder can. An agreed, building or released request is revised first. Give the spec as specification, or as an edited outcome-spec/v1 file for this request (outcomeSpec), of which only the specification is used. If the spec isn't ready or questions are open, nothing changes.",
      "Proposed a revised specification for",
      withId.extend({
        reason: z.string().trim().min(1).max(2_000).describe(
          "Why the specification changed. It is kept on the new version and shown next to the agreement.",
        ),
        specification: jsonOr(
          SpecificationContentSchema,
        ).optional().describe(
          "The revised specification, as edit_specification takes it: an object or JSON text.",
        ),
        outcomeSpec: z.union([
          z.string().min(1),
          z.record(z.string(), z.unknown()),
        ]).optional().describe(
          "The revised spec as an edited outcome-spec/v1 document for this request: a file path relative to the repository, an https URL, JSON text, or an object.",
        ),
        basedOnVersion: z.coerce.number().int().min(1).optional().describe(
          "The version the change starts from; refused if a newer one exists. Defaults to outcomeSpec's specification.version.",
        ),
      }),
      async (s, who, a, context) =>
        s.reviseSpecification(who, a.id, {
          reason: a.reason,
          ...(a.specification !== undefined && { content: a.specification }),
          ...(a.outcomeSpec !== undefined && {
            outcomeSpec: await readJsonInput(a.outcomeSpec, {
              repoDir: context.repoDir,
              fetch: (url, init) => globalThis.fetch(url, init),
            }, "outcome spec"),
          }),
          ...(a.basedOnVersion !== undefined &&
            { basedOnVersion: a.basedOnVersion }),
        }),
    ),

    record_usage: {
      description:
        "Record the model tokens one run spent on a request, as usage-<id>-<key>, so the request page shows them and the list a daily total. " +
        "Give them one way: " +
        "model and tokens (a cli-agent invocation's), models (a list of { model, input, output, cacheRead, cacheWrite }), or ampUsage (the text of amp threads usage --details with --start and --end). " +
        "With none of them, as from an agent that reports no tokens, it records nothing and says so. " +
        "The same source and ref again replaces the record; only whoever recorded it may. " +
        "Tokens with none of input, output, cacheRead or cacheWrite are refused. " +
        "Anyone who can read the request may record, and a stand-in agent for its own turn: on a request it is on, or one where the rule gives it a turn now. " +
        "The request itself doesn't change.",
      arguments: withId.extend({
        source: z.string().describe(
          "What ran the model, in lower case: amp, cli-agent, or another such as dredge.",
        ),
        ref: z.string().nullable().optional().describe(
          "The run, unique within the source: a cli-agent invocationId, or for Amp the thread and the start of the window, such as T-…@2026-12-06T09:00:00Z. Needed with tokens; a workflow passes null when its agent reported none.",
        ),
        purpose: z.string().optional().describe(
          "What the run was for, such as builder stand-in turn or spec review.",
        ),
        model: z.string().nullable().optional().describe(
          "The model, with tokens: as a cli-agent invocation names it.",
        ),
        // Token counts, not secrets: marking them sensitive would vault the counts the page shows.
        // swamp-quality-ignore credentials-sensitive-field
        tokens: jsonOr(z.unknown()).nullable().optional().describe(
          "A cli-agent invocation's tokens: { input, output, cacheRead, cacheWrite }, input counting cache reads.",
        ),
        models: jsonOr(z.unknown()).optional().describe(
          "Each model's tokens: [{ model, input, output, cacheRead, cacheWrite }], input counting cache reads.",
        ),
        ampUsage: z.string().optional().describe(
          "The text amp threads usage <thread> --details --start … --end … printed for the time spent on this request.",
        ),
        startedAt: z.string().nullable().optional().describe(
          "When the run began (ISO 8601). Taken from ampUsage's scope when left out.",
        ),
        spentAt: z.string().optional().describe(
          "When it ended (ISO 8601); the day it counts on. Taken from ampUsage's scope, else now.",
        ),
      }),
      execute: (
        args: { as?: string; id: string } & Record<string, unknown>,
        context: CaptureContext,
      ) =>
        run(context, async (services, store) => {
          // A workflow passes null for what its agent's output leaves out.
          const { as: _, id: ref, ...given } = args;
          const report = Object.fromEntries(
            Object.entries(given).filter(([, v]) => v !== null),
          );
          const { stored, record } = await services.usage(
            actingAs(args, context),
            ref,
            report as never,
          );
          if (record === null) {
            context.logger.info(
              "The run reported no tokens, so nothing was recorded on request #{number} ({id})",
              {
                number: stored.number,
                id: stored.request.id,
              },
            );
            return;
          }
          const key = (await sha256(`${record.source}\n${record.ref}`))
            .slice(0, 16);
          const name = `usage-${record.requestId}-${key}`;
          requireSameRecorder(await context.readResource(name), record);
          store.add(await context.writeResource("usage", name, { ...record }));
          context.logger.info(
            "Recorded {tokens} tokens from {source} {ref} on request #{number} ({id})",
            {
              tokens: usageTokens(record.models),
              source: record.source,
              ref: record.ref,
              number: stored.number,
              id: record.requestId,
            },
          );
        }),
    },
    review_prompt: {
      description:
        "Write what a reviewer is asked about the specification up for agreement. Only a reviewer on the request can.",
      arguments: withId,
      execute: (args: { as?: string; id: string }, context: CaptureContext) =>
        run(context, async (services, store) => {
          const { stored, version, prompt } = await services.reviewPrompt(
            actingAs(args, context),
            args.id,
          );
          // Named by id, as args.id may be the request's number.
          const { id } = stored.request;
          store.add(
            await context.writeResource("reviewPrompt", `review-prompt-${id}`, {
              requestId: id,
              number: stored.number,
              version,
              prompt,
            }),
          );
          context.logger.info(
            "Wrote the review prompt for version {version} of request #{number} ({id})",
            { version, number: stored.number, id },
          );
        }),
    },
    stand_in_prompt: {
      description:
        "Write what a stand-in agent is asked on its turn (stand-in-prompt-<id>). Refused unless one person holds both roles on the request and, for its status, the rule gives this stand-in's role the turn: the builder agent until the spec is agreed, the requester agent from Agreed on.",
      arguments: withId.extend({
        point: point.describe(
          "The discussion point: clarify, recipe, effects, open_questions, proposal, revision, router_test or duplicates. Left out or blank, it is taken from where the discussion is.",
        ),
      }),
      execute: (
        args: {
          as?: string;
          id: string;
          point?: (typeof DISCUSSION_POINTS)[number];
        },
        context: CaptureContext,
      ) =>
        run(context, async (services, store) => {
          const who = actingAs(args, context);
          const { stored, standIn, point, prompt } = await services
            .standInPrompt(who, args.id, args.point);
          const { id } = stored.request;
          store.add(
            await context.writeResource(
              "standInPrompt",
              `stand-in-prompt-${id}`,
              { requestId: id, number: stored.number, standIn, point, prompt },
            ),
          );
          context.logger.info(
            "Wrote the {standIn} agent's prompt on {point} for request #{number} ({id})",
            { standIn, point, number: stored.number, id },
          );
        }),
    },
    record_stand_in_turn: change(
      "Record a stand-in agent's turn: its comments and questions, and the builder agent's draft, proposal or revision. It joins the request first if it isn't on it. Refused unless the rule gives it the turn, as for stand_in_prompt. It can never agree, ask for changes, resolve questions, record builds or router tests, withdraw, or close a duplicate. On a turn the Capture app brought in for a change recorded elsewhere, it also notes that change as seen (stand-in-seen-<id>).",
      "Recorded a stand-in turn on",
      withId.extend({
        point: point.describe(
          "The discussion point the turn was asked about, as stand_in_prompt took it.",
        ),
        turn: jsonOr(StandInTurnSchema).describe(
          "{ messages: [{ kind: comment | question, body }], specification?, propose?, revisionReason? }, as an object or JSON text.",
        ),
      }),
      async (s, who, a, context, store) => {
        const stored = await s.recordStandInTurn(who, a.id, a.turn, a.point);
        // A turn the Capture app brought in for a change recorded elsewhere
        // has answered it: the app notes the change as seen only now (#71).
        const name = `stand-in-lock-${stored.request.id}`;
        const held = await context.readResource(name);
        if (held?.seen && lockHeld(held, new Date())) {
          store.add(
            await context.writeResource(
              "standInSeen",
              `stand-in-seen-${stored.request.id}`,
              held.seen as Record<string, unknown>,
            ),
          );
          const { seen: _seen, ...rest } = held;
          store.add(await context.writeResource("standInLock", name, rest));
        }
        return stored;
      },
    ),
    record_review: change(
      "Record a review of the specification up for agreement: each finding becomes a question, the verdict a decision, and a major revision or not_safe asks for changes. Only a reviewer on the request can.",
      "Recorded a review of",
      withId.extend({
        review: jsonOr(
          z.object({
            verdict: z.enum(REVIEW_VERDICTS),
            summary: z.string().max(2_000).optional(),
            findings: z.array(
              z.object({ id: z.string(), text: z.string() }),
            ),
          }),
        ).describe(
          "{ verdict: ready | minor_revision | major_revision | not_safe, summary?, findings: [{ id, text }] }, as an object or JSON text.",
        ),
        version: z.coerce.number().int().min(1).optional().describe(
          "The version reviewed. If another version is up for agreement now, the review is refused.",
        ),
      }),
      (s, who, a) => s.recordReview(who, a.id, a.review, a.version),
    ),

    export_outcome_spec: {
      description:
        "Export an agreed request again as outcome-spec/v1 (or Markdown). Agreeing already wrote the outcome spec; this records another export and leaves the request agreed. With `out`, it also writes the document to that file, for a factory to read.",
      arguments: withId.extend({
        format: z.enum(EXPORT_FORMATS).default("outcome-spec/v1+json").describe(
          "The document's format.",
        ),
        out: z.string().min(1).optional().describe(
          "A file to write the document to as well: a path relative to the repository, or in full. A file already there is replaced.",
        ),
      }),
      execute: (
        args: {
          as?: string;
          id: string;
          format: (typeof EXPORT_FORMATS)[number];
          out?: string;
        },
        context: CaptureContext,
      ) =>
        run(context, async (services, store) => {
          // Checked first, so a refused path exports nothing.
          if (
            args.out && !args.out.startsWith("/") &&
            args.out.split(/[\\/]/).includes("..")
          ) {
            throw new DomainError(
              "invalid_input",
              `${args.out} is outside the repository. Give a path in it, or a full path.`,
            );
          }
          const { stored, document } = await services.export(
            actingAs(args, context),
            args.id,
            args.format,
          );
          if (args.out) {
            await Deno.writeTextFile(
              args.out.startsWith("/")
                ? args.out
                : `${context.repoDir}/${args.out}`,
              typeof document === "string"
                ? document
                : `${JSON.stringify(document, null, 2)}\n`,
            );
          }
          // Named by id, as args.id may be the request's number.
          const { id, updatedAt: exportedAt } = stored.request;
          store.add(
            typeof document === "string"
              ? await context.writeResource(
                "outcomeSpecMarkdown",
                `outcome-spec-md-${id}`,
                {
                  requestId: id,
                  format: "markdown",
                  markdown: document,
                  exportedAt,
                },
              )
              : await context.writeResource(
                "outcomeSpec",
                `outcome-spec-${id}`,
                { ...document },
              ),
          );
          context.logger.info("Exported request #{number} ({id}) as {format}", {
            number: stored.number,
            id,
            format: args.format,
          });
          if (args.out) {
            context.logger.info("Wrote it to {out}", { out: args.out });
          }
        }),
    },

    record_build_result: {
      description:
        "Record a build-result/v1 or /v2 against the request its source.url names. " +
        "The first moves an agreed request to building, unless start_building already did. " +
        "It is released once the latest build is a published v2 whose recipe has every agreed phrase as written and the agreed answer when there is nothing to show, every example passed, and the outcome owner has sent each phrase through puddlerouter with the published version (record_router_test). " +
        "The same result twice changes nothing. " +
        "A result already recorded under its published version may be recorded again with examples added and nothing else changed, builtAt included.",
      arguments: z.object({
        as,
        result: z.union([
          z.string().min(1),
          z.record(z.string(), z.unknown()),
        ]).describe(
          "The build result: a file path relative to the repository, an https URL, JSON text, or an object.",
        ),
      }),
      execute: (
        args: { as?: string; result: string | Record<string, unknown> },
        context: CaptureContext,
      ) =>
        run(context, async (services, store) => {
          const raw = await readJsonInput(args.result, {
            repoDir: context.repoDir,
            fetch: (url, init) => globalThis.fetch(url, init),
          });
          const stored = await services.recordBuildResult(
            actingAs(args, context),
            raw,
          );
          // The same result again saves nothing; write it so a step reading
          // the output still gets the request, as create_request does.
          if (!store.wrote(stored.request.id)) await store.saveRequest(stored);
          const { request } = stored;
          context.logger.info(
            "Recorded a build result for request #{number} ({id}): now {status}, revision {version}",
            {
              number: stored.number,
              id: request.id,
              status: request.status,
              version: stored.version,
            },
          );
          const current = currentBuild(request);
          if (request.status !== "released" && current?.result.published) {
            context.logger.info("Not released yet: {problems}", {
              problems: releaseProblems(request, current).join(" "),
            });
          }
        }),
    },

    app_step: {
      description:
        "Take one of the Capture app's steps as the person whose swamp serve login is principal, by the people list (add_person or update_person principal=user:…). Anyone not on it is refused. The app runs it only through the @puddleworks/capture-app-step workflow, which passes the run's own login, so the app can't say who acts. whoami writes who the login is (signed-in-<nonce>); each other step runs the method the Slack app runs for it, as that person.",
      arguments: z.object({
        principal: z.string().max(300).describe(
          "The swamp serve login acting, such as user:alice. The workflow passes run.initiatedBy.",
        ),
        step: z.enum(APP_STEPS).describe("The step to take."),
        id: z.string().max(100).default("").describe(
          "The request's id; blank only for whoami and raise.",
        ),
        nonce: z.string().regex(/^[A-Za-z0-9-]{0,64}$/).default("").describe(
          "whoami only: names the signedIn data it writes, so the app finds it.",
        ),
        version: z.coerce.number().int().min(0).default(0).describe(
          "agree: the specification version shown.",
        ),
        note: reason("requestChanges: what should change."),
        reason: reason("withdraw: why it is withdrawn."),
        body: z.string().max(20_000).default("").describe(
          "reply: what it says.",
        ),
        questionId: z.string().max(100).default("").describe(
          "resolveQuestion: the question's message id.",
        ),
        result: z.string().max(200_000).default("").describe(
          "recordBuildResult: the build result's JSON or https URL.",
        ),
        specification: z.string().max(200_000).default("").describe(
          "editSpecification: the specification, as JSON text.",
        ),
        title: z.string().max(200).default("").describe("raise: the title."),
        description: z.string().max(20_000).default("").describe(
          "raise: what is wanted.",
        ),
        currentProcess: z.string().max(20_000).default("").describe(
          "raise: how it is done today.",
        ),
        phrase: z.string().max(500).default("").describe(
          "raise: the phrase someone would ask, if there is one.",
        ),
        idempotencyKey: z.string().max(200).default("").describe(
          "raise: the same key from the same person gives the same request.",
        ),
        testVersion: z.string().max(100).default("").describe(
          "recordRouterTest and recordAcceptanceTest: the version tried.",
        ),
        results: z.string().max(200_000).default("").describe(
          "recordRouterTest and recordAcceptanceTest: one entry per line, as JSON text.",
        ),
      }),
      execute: async (
        args: AppStepInput & { principal: string; nonce: string },
        context: CaptureContext,
      ): Output => {
        let call = null as ReturnType<typeof appStepCall> | null;
        const found = await run(context, async (services, store) => {
          const person = await services.signedIn(args.principal);
          // catchUp takes no step: app_stand_in looks for changes made elsewhere.
          if (args.step === "catchUp") {
            await services.catchUp(person, args.id);
            return;
          }
          if (args.step !== "whoami") {
            call = appStepCall(args, person.email);
            return;
          }
          if (!args.nonce) {
            throw new DomainError("invalid_input", "whoami needs a nonce.");
          }
          store.add(
            await context.writeResource(
              "signedIn",
              `signed-in-${args.nonce}`,
              {
                principal: args.principal,
                userId: person.userId,
                name: person.name,
                email: person.email,
                isBuilder: person.isBuilder,
              },
            ),
          );
          context.logger.info("{principal} is {name} <{email}>", {
            principal: args.principal,
            name: person.name,
            email: person.email,
          });
        });
        if (call === null) return found;
        const { method, args: input } = call;
        context.logger.info("{principal} takes {step} as {as}", {
          principal: args.principal,
          step: args.step,
          as: input.as,
        });
        return await runMethod(method, input, context);
      },
    },

    app_stand_in: {
      description:
        "After a step taken in the Capture app, say whether a stand-in agent takes its turn, as the Slack app would bring one in: " +
        "on an open request one person holds both roles of, after a reply, submitting, asking for changes, editing the spec or resolving a question, or (catchUp, which only the request's owner may run) a revision or failed router test recorded elsewhere since the app last looked, " +
        "with standInAgent set and the stand-in for the role named by builderAgentAs or requesterAgentAs. " +
        "Writes stand-in-next-<id>, and stand-in-seen-<id> while standInAgent is set; while it is blank, it removes the request's stand-in-seen-<id>, so stand-ins start fresh when turned on again, except that a change recorded elsewhere counts as seen only once record_stand_in_turn records the turn that answers it; the @puddleworks/capture-app-step workflow then runs @puddleworks/capture-stand-in when it is due. " +
        "principal must be someone in the people list.",
      arguments: z.object({
        principal: z.string().max(300).describe(
          "The swamp serve login that took the step. The workflow passes run.initiatedBy.",
        ),
        step: z.enum(APP_STEPS).describe("The step just taken."),
        id: z.string().max(100).default("").describe("The request's id."),
      }),
      execute: (
        args: { principal: string; step: AppStepInput["step"]; id: string },
        context: CaptureContext,
      ): Output =>
        run(context, async (services, store) => {
          const person = await services.signedIn(args.principal);
          if (args.step === "catchUp") await services.catchUp(person, args.id);
          const { standInAgent: agent, builderAgentAs, requesterAgentAs } =
            context.globalArgs;
          const agents = {
            builderAs: builderAgentAs,
            requesterAs: requesterAgentAs,
          };
          // As Slack's sync, after every step: a revision or failed router
          // test since the last look comes first, then the step's own point.
          let changed: DiscussionPoint | null = null;
          // What to note as seen: now, unless a turn answers the change,
          // when record_stand_in_turn notes it (#71).
          let seenNow:
            | { requestId: string; status: string; routerTests: number }
            | null = null;
          // With stand-ins off, forget how far the app followed the request,
          // so they start fresh when turned on again (#74).
          // One they can no longer see has nothing of theirs to forget.
          if (!agent && args.id) {
            const stored = await services.get(person.email, args.id).catch(
              (e) => {
                if (e instanceof DomainError) return null;
                throw e;
              },
            );
            if (stored) {
              await context.deleteResource(
                `stand-in-seen-${stored.request.id}`,
              );
            }
          }
          if (agent && args.id) {
            const stored = await services.get(person.email, args.id);
            const { request } = stored;
            const seen = await context.readResource(
              `stand-in-seen-${request.id}`,
            ) as StandInSeen | null;
            if (seen || (request.status !== "draft" && !isClosed(request))) {
              changed = changedSince(seen, request);
              const now = {
                requestId: request.id,
                status: request.status,
                routerTests: (request.routerTests ?? []).length,
              };
              if (
                seen?.status !== now.status ||
                seen.routerTests !== now.routerTests
              ) {
                seenNow = now;
              }
            }
          }
          const after = changed ?? STAND_IN_AFTER[args.step];
          let next = null;
          if (agent && args.id && after !== undefined) {
            let point = after ?? undefined;
            if (args.step === "submit" && !changed) {
              const stored = await services.get(person.email, args.id);
              const all = await store.allRequests();
              if (possibleDuplicates(stored.request, all).length > 0) {
                point = "duplicates";
              }
            }
            next = await services.standInAfter(person, args.id, agents, point);
          }
          let id = next?.stored.request.id ?? args.id;
          // One turn per request at a time, as in Slack. Swamp holds this
          // behavior's lock for the whole method, so two runs can't both
          // find the request free and both take it.
          let lock = "";
          let busy = false;
          if (next) {
            id = next.stored.request.id;
            const lockName = `stand-in-lock-${id}`;
            if (lockHeld(await context.readResource(lockName), new Date())) {
              busy = true;
            } else {
              lock = crypto.randomUUID();
            }
          }
          const due = next !== null && !busy;
          // A change a turn answers counts as seen once that turn is
          // recorded, so one whose turn fails or can't start yet is still
          // due at the next look.
          const answersChange = changed !== null && next !== null;
          if (seenNow && !answersChange) {
            store.add(
              await context.writeResource(
                "standInSeen",
                `stand-in-seen-${seenNow.requestId}`,
                seenNow,
              ),
            );
          }
          const turnTimeoutMs = context.globalArgs.standInTurnMinutes * 60_000;
          store.add(
            await context.writeResource(
              "standInNext",
              `stand-in-next-${id || "none"}`,
              {
                due,
                id,
                agent: due ? agent : "",
                standInAs: due ? next!.standIn.email : "",
                point: due ? next!.point ?? "" : "",
                lock,
                turnTimeoutMs,
              },
            ),
          );
          // Claimed last, so a step that failed before it holds nothing.
          if (lock) {
            const since = new Date();
            store.add(
              await context.writeResource(
                "standInLock",
                `stand-in-lock-${id}`,
                {
                  requestId: id,
                  held: true,
                  claim: lock,
                  since: since.toISOString(),
                  until: lockUntil(since, turnTimeoutMs),
                  ...(answersChange && seenNow ? { seen: seenNow } : {}),
                },
              ),
            );
          }
          context.logger.info(
            busy
              ? "{name} is already taking a turn on request #{number}; none starts after {step}"
              : next
              ? "{name} takes its turn on request #{number} after {step}"
              : "No stand-in takes a turn after {step}",
            {
              name: next?.standIn.name,
              number: next?.stored.number,
              step: args.step,
            },
          );
        }),
    },

    app_stand_in_done: {
      description:
        "After a stand-in's turn the Capture app brought in, free its request for the next, if this turn still holds it (lock is the claim app_stand_in made). The @puddleworks/capture-app-step workflow runs it however the turn ended.",
      arguments: z.object({
        principal: z.string().max(300).describe(
          "The swamp serve login that took the step. The workflow passes run.initiatedBy.",
        ),
        id: z.string().min(1).max(100).describe("The request's id."),
        lock: z.string().min(1).max(100).describe(
          "The claim app_stand_in made on the request.",
        ),
      }),
      execute: (
        args: { principal: string; id: string; lock: string },
        context: CaptureContext,
      ): Output =>
        // The claim says which turn this is, so a login changed meanwhile
        // can't leave the request held.
        run(context, async (_services, store) => {
          const name = `stand-in-lock-${args.id}`;
          const held = await context.readResource(name);
          // A lapsed claim another turn has since taken stays that turn's.
          if (held?.claim !== args.lock || held.held !== true) {
            context.logger.info(
              "The stand-in's turn on {id} no longer holds it",
              { id: args.id },
            );
            return;
          }
          // A change its turn didn't answer stays unseen (#71).
          const { seen: _seen, ...rest } = held;
          store.add(
            await context.writeResource("standInLock", name, {
              ...rest,
              held: false,
            }),
          );
          context.logger.info(
            "{principal}'s step freed request {id} for the next stand-in turn",
            { principal: args.principal, id: args.id },
          );
        }),
    },

    export_snapshot: {
      description:
        "Write everything Capture holds, people and every request whatever its sharing, to a new capture-snapshot/v1 file, so another repository can import it. The file holds people's emails.",
      arguments: z.object({
        path: z.string().min(1).describe(
          "Where to write the snapshot, relative to the repository. There must be no file there yet.",
        ),
      }),
      execute: (args: { path: string }, context: CaptureContext) =>
        run(context, async (services, store) => {
          const file = args.path.startsWith("/")
            ? args.path
            : `${context.repoDir}/${args.path}`;
          const snapshot = await services.exportSnapshot();
          try {
            await Deno.writeTextFile(
              file,
              `${JSON.stringify(snapshot, null, 2)}\n`,
              { createNew: true, mode: 0o600 },
            );
          } catch (e) {
            if (e instanceof Deno.errors.AlreadyExists) {
              throw new Error(
                `${args.path} already exists. Name a new file, so no earlier snapshot is lost.`,
              );
            }
            throw e;
          }
          store.add(
            await context.writeResource("exportResult", "export-latest", {
              path: args.path,
              people: snapshot.people.length,
              requests: snapshot.requests.length,
              exportedAt: snapshot.exportedAt,
            }),
          );
          context.logger.info(
            "Exported {people} people and {requests} requests to {path}",
            {
              people: snapshot.people.length,
              requests: snapshot.requests.length,
              path: args.path,
            },
          );
        }),
    },

    import: {
      description:
        "Bring in a capture-snapshot/v1 file, as export_snapshot or Capture's old Node app wrote. Adds only what isn't here yet, so it is safe to run again.",
      arguments: z.object({
        path: z.string().min(1).describe(
          "The snapshot file, relative to the repository.",
        ),
      }),
      execute: (args: { path: string }, context: CaptureContext) =>
        run(context, async (services, store) => {
          const file = args.path.startsWith("/")
            ? args.path
            : `${context.repoDir}/${args.path}`;
          const text = await Deno.readTextFile(file);
          let snapshot: Snapshot;
          try {
            snapshot = JSON.parse(text);
          } catch {
            // The parser's own message can quote the file, so it isn't passed on.
            throw new DomainError(
              "invalid_input",
              `${args.path} isn't valid JSON, so nothing was imported.`,
            );
          }
          const counts = await services.importSnapshot(snapshot);
          store.add(
            await context.writeResource("importResult", "import-latest", {
              path: args.path,
              snapshotExportedAt: snapshot.exportedAt,
              ...counts,
              importedAt: new Date().toISOString(),
            }),
          );
          context.logger.info(
            "Imported {peopleAdded} people and {requestsAdded} requests ({peopleSkipped} and {requestsSkipped} already here); numbered {requestsNumbered} requests; carried {loginsCarried} swamp logins and left {loginsDropped} off, as already someone's here or on a stand-in",
            { ...counts },
          );
        }),
    },
  },
};
