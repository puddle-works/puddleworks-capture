// The use cases. Each names who is acting by email, loads a request, applies
// one domain rule and saves it; the rules themselves live in ../domain. swamp
// runs one method of a behavior at a time, so nobody else can save between
// the load and the save.
import {
  addRequester,
  agree,
  canRead,
  closeAsDuplicate,
  countByStage,
  createRequest,
  currentPoint,
  decline,
  type DiscussionPoint,
  DomainError,
  editDetails,
  editSpecification,
  type ExportFormat,
  heldByOnePerson,
  inviteParticipant,
  isClosed,
  joinAsBuilder,
  latestSpecification,
  type Message,
  type NewRequest,
  type OutcomeSpecV1,
  OutcomeSpecV1Schema,
  parseBuildResult,
  type Participant,
  participantOf,
  type Person,
  planTriage,
  possibleDuplicates,
  postMessage,
  propose,
  quickAgree,
  type QuickAgreeLimits,
  quickCloseAsDuplicate,
  quickSubmit,
  quickWithdraw,
  recordAcceptanceTest,
  recordBuildResult,
  recordDelivery,
  recordExport,
  recordReview,
  recordRouterTest,
  recordStandInTurn,
  type RegistrySearch,
  removeParticipant,
  removeRequester,
  reopen,
  type Request,
  requestChanges,
  type RequestCount,
  type RequestDetails,
  requestIdOf,
  type RequestStatus,
  requireStandInTurn,
  resolveQuestion,
  type Review,
  reviewPrompt,
  reviewVersion,
  revise,
  reviseSpecification,
  type Role,
  roleOf,
  type SimilarRequest,
  similarRequests,
  specHashInput,
  type SpecificationContent,
  SpecificationContentSchema,
  type SpecKind,
  standInPrompt,
  type StandInRole,
  standInRole,
  type StandInTurn,
  startBuilding,
  submit,
  toMarkdown,
  toOutcomeSpecV1,
  transferOwnership,
  type TriageOptions,
  type TriagePlan,
  upgradeRequest,
  type UsageRecord,
  usageRecord,
  type UsageReport,
  UsageReportSchema,
  withdraw,
} from "../domain/index.ts";
import type { CaptureStore, Stored } from "./ports.ts";
import {
  type ImportCounts,
  type Snapshot,
  SnapshotSchema,
} from "./snapshot.ts";

export interface ServiceDeps {
  store: CaptureStore;
  /** Now, as an ISO 8601 string. */
  clock: () => string;
  newId: () => string;
  /** Where the request pages are, with no trailing slash. */
  appUrl: string;
  /**
   * Asks Search what already exists for a new request, quoting `ref`; its
   * candidates join the request's own. Absent: Search isn't asked.
   */
  search?: (text: string, ref: string, at: string) => Promise<RegistrySearch>;
  /** The kind a new request's spec starts as. Absent: recipe. */
  newSpecKind?: SpecKind;
  /** How far Quick Agree may go. Absent: it is off. */
  quickAgree?: QuickAgreeLimits;
}

/** Statuses a builder could still join a request in. */
const OPEN: readonly RequestStatus[] = [
  "discussing",
  "ready_for_agreement",
  "agreed",
  "building",
];

/** The specification's ETag: changes whenever the current version is edited or moves on. */
export function specificationEtag(request: Request): string {
  const spec = latestSpecification(request);
  return spec
    ? `"v${spec.version}-${spec.status}-${spec.updatedAt}"`
    : `"none"`;
}

/** The whole request's ETag: every saved change to it, of any kind, raises it. */
export function requestEtag(stored: Stored): string {
  return `r${stored.version}`;
}

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** The number in a reference such as "12" or "#12"; undefined for an id. */
export function numberIn(ref: string): number | undefined {
  const found = /^#?(\d+)$/.exec(ref.trim());
  return found ? Number(found[1]) : undefined;
}

/** Oldest first; the id breaks a tie so the order is always the same. */
function oldestFirst(a: Stored, b: Stored): number {
  const at = a.request.createdAt.localeCompare(b.request.createdAt);
  return at !== 0 ? at : a.request.id.localeCompare(b.request.id);
}

/** Newest change first; the id breaks a tie so the order is always the same. */
function newestFirst(a: Stored, b: Stored): number {
  const at = b.request.updatedAt.localeCompare(a.request.updatedAt);
  return at !== 0 ? at : b.request.id.localeCompare(a.request.id);
}

export type Services = ReturnType<typeof createServices>;

export function createServices(
  deps: ServiceDeps,
) {
  const { store, clock, newId, appUrl, search: askSearch, newSpecKind } = deps;
  async function personByEmail(email: string): Promise<Person | undefined> {
    const wanted = email.trim().toLowerCase();
    return (await store.allPeople()).find((p) => p.email === wanted);
  }

  /**
   * Who `email` is. Capture acts only for people in its people list. A
   * stand-in agent acts only through its turn (stand_in_prompt and
   * record_stand_in_turn), which checks the rule first, so every other
   * method refuses it.
   */
  async function actor(email: string, standInTurn = false): Promise<Person> {
    const person = await personByEmail(email);
    if (!person) {
      throw new DomainError(
        "not_found",
        standInTurn
          ? `${email} isn't in Capture's people list. Add a stand-in agent with add_person with standIn=builder or standIn=requester, then try again.`
          : `${email} isn't in Capture's people list. Add them with add_person, then try again.`,
      );
    }
    if (person.standIn && !standInTurn) {
      throw new DomainError(
        "not_allowed",
        `${person.name} is a stand-in agent; it acts only through stand_in_prompt and record_stand_in_turn.`,
      );
    }
    return person;
  }

  /** A request by its number (12 or #12) or its id. */
  async function find(ref: string): Promise<Stored | undefined> {
    const number = numberIn(ref);
    if (number === undefined) return store.getRequest(ref);
    return (await store.allRequests()).find((s) => s.number === number);
  }

  /**
   * Gives every request without a number one, oldest first, after the
   * highest already given, and saves it; `adding` are new ones not saved
   * yet, so each is saved once. Numbering isn't a change to the request, so
   * its version stays as it was. Says how many it numbered and the next number.
   */
  async function numberRequests(
    adding: Stored[] = [],
  ): Promise<{ numbered: number; next: number }> {
    const all = [...await store.allRequests(), ...adding];
    let last = Math.max(0, ...all.map((s) => s.number ?? 0));
    const waiting = all.filter((s) => s.number === null).sort(oldestFirst);
    for (const stored of waiting) {
      await store.saveRequest({ ...stored, number: ++last });
    }
    return { numbered: waiting.length, next: last + 1 };
  }

  async function load(person: Person, ref: string): Promise<Stored> {
    const stored = await find(ref);
    // A request you can't see answers as missing, so its existence isn't leaked.
    if (!stored || !canRead(stored.request, person)) {
      throw new DomainError(
        "not_found",
        "There is no such request, or it isn't shared with you.",
      );
    }
    return stored;
  }

  /** Load, change, save. A change that leaves the request as it was saves nothing. */
  async function mutate(
    as: string,
    id: string,
    change: (
      request: Request,
      person: Person,
      at: string,
    ) => Request | Promise<Request>,
  ): Promise<Stored> {
    const person = await actor(as);
    const stored = await load(person, id);
    const next = await change(stored.request, person, clock());
    if (next === stored.request) return stored;
    const saved = { ...stored, request: next, version: stored.version + 1 };
    await store.saveRequest(saved);
    return saved;
  }

  /**
   * A change to a request's requesters, which any builder may make on a
   * request they can't read otherwise; anyone else sees what they can read.
   */
  async function changeRequesters(
    as: string,
    id: string,
    change: (request: Request, person: Person, at: string) => Request,
  ): Promise<{ stored: Stored; changed: boolean }> {
    const person = await actor(as);
    const stored = await find(id);
    if (!stored || !(person.isBuilder || canRead(stored.request, person))) {
      throw new DomainError(
        "not_found",
        `There is no request ${id}, or it isn't shared with you.`,
      );
    }
    const next = change(stored.request, person, clock());
    if (next === stored.request) return { stored, changed: false };
    const saved = { ...stored, request: next, version: stored.version + 1 };
    await store.saveRequest(saved);
    return { stored: saved, changed: true };
  }

  /**
   * The request and the stand-in, once the rule gives it a turn. The stand-in
   * may not be on the request yet, so it isn't read as the stand-in.
   */
  async function standInTurn(as: string, id: string, point?: DiscussionPoint) {
    const standIn = await actor(as, true);
    const stored = await find(id);
    if (!stored) {
      throw new DomainError("not_found", "There is no such request.");
    }
    const at = point ?? currentPoint(stored.request);
    requireStandInTurn(stored.request, await store.allPeople(), standIn, at);
    return { stored, standIn, at };
  }

  /** The email an agent may act for: someone else in the people list, not a stand-in. */
  async function checkActsFor(
    actsFor: string,
    email: string,
    standIn?: StandInRole,
  ): Promise<string> {
    const forEmail = actsFor.trim().toLowerCase();
    if (standIn) {
      throw new DomainError(
        "invalid_input",
        "A stand-in agent can't act for anyone with Quick Agree.",
      );
    }
    if (forEmail === email) {
      throw new DomainError(
        "invalid_input",
        "Someone can't act for themselves.",
      );
    }
    const owner = await personByEmail(forEmail);
    if (!owner || owner.standIn) {
      throw new DomainError(
        "invalid_input",
        `${forEmail} isn't a person in the people list.`,
      );
    }
    return forEmail;
  }

  /**
   * A swamp serve login for `person`, checked: one person each, and never a
   * stand-in, which acts only through its turn. "" means none.
   */
  async function checkPrincipal(principal: string, person: Person) {
    if (principal === "") return;
    if (person.standIn) {
      throw new DomainError(
        "invalid_input",
        `${person.name} is a stand-in agent, so it can't have a swamp login.`,
      );
    }
    const holder = (await store.allPeople()).find((p) =>
      p.principal === principal && p.userId !== person.userId
    );
    if (holder) {
      throw new DomainError(
        "invalid_input",
        `${principal} is already ${holder.email}'s swamp login.`,
      );
    }
  }

  return {
    /**
     * The usage record for a run that spent tokens on a request, checked: the
     * person reporting must be able to read it. A stand-in agent reports its
     * own turn's usage, on a request it is on or the rule gives it a turn on
     * now: its turn may have been refused, or not yet put on the request.
     * Nothing on the request changes; the caller keeps the record. A report
     * with no tokens, from an agent that reports none, has no record.
     */
    async usage(
      as: string,
      id: string,
      report: UsageReport,
    ): Promise<{ stored: Stored; record: UsageRecord | null }> {
      const person = await actor(as, true);
      const stored = person.standIn ? await find(id) : await load(person, id);
      if (!stored) {
        throw new DomainError("not_found", "There is no such request.");
      }
      if (
        person.standIn && !participantOf(stored.request, person.userId)
      ) {
        requireStandInTurn(
          stored.request,
          await store.allPeople(),
          person,
          currentPoint(stored.request),
        );
      }
      // A model with no tokens counts too, as cli-agent reports some providers.
      const { tokens, models, ampUsage } = report;
      if ([tokens, models, ampUsage].every((v) => v === undefined)) {
        return { stored, record: null };
      }
      const parsed = UsageReportSchema.safeParse(report);
      if (!parsed.success) {
        throw new DomainError(
          "invalid_input",
          `The usage report isn't valid: ${
            parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`)
              .join("; ")
          }`,
        );
      }
      return {
        stored,
        record: usageRecord(
          parsed.data,
          stored.request.id,
          person,
          clock(),
        ),
      };
    },

    async addPerson(
      input: {
        email: string;
        name: string;
        builder: boolean;
        standIn?: StandInRole;
        principal?: string;
        actsFor?: string;
      },
    ): Promise<Person> {
      const email = input.email.trim().toLowerCase();
      if (await personByEmail(email)) {
        throw new DomainError(
          "invalid_input",
          `${email} is already in the people list; change them with update_person.`,
        );
      }
      const person: Person = {
        userId: newId(),
        name: input.name.trim(),
        email,
        isBuilder: input.builder,
        ...(input.standIn && { standIn: input.standIn }),
        ...(input.principal && { principal: input.principal }),
        ...(input.actsFor &&
          { actsFor: await checkActsFor(input.actsFor, email, input.standIn) }),
      };
      await checkPrincipal(input.principal ?? "", person);
      await store.savePerson(person);
      return person;
    },

    /**
     * Changes the people list only: requests keep the name someone had when
     * they joined. A principal of "" takes their swamp login away.
     */
    async updatePerson(
      input: {
        email: string;
        name?: string;
        builder?: boolean;
        principal?: string;
        actsFor?: string;
      },
    ): Promise<Person> {
      const found = await actor(input.email, true);
      const { principal: _, actsFor: __, ...rest } = found;
      const principal = input.principal ?? found.principal ?? "";
      const actsFor = input.actsFor === undefined
        ? found.actsFor ?? ""
        : input.actsFor &&
          await checkActsFor(input.actsFor, found.email, found.standIn);
      const person: Person = {
        ...rest,
        name: input.name?.trim() ?? found.name,
        isBuilder: input.builder ?? found.isBuilder,
        ...(principal && { principal }),
        ...(actsFor && { actsFor }),
      };
      if (input.principal !== undefined) {
        await checkPrincipal(input.principal, person);
      }
      await store.savePerson(person);
      return person;
    },

    actor,

    /**
     * The stand-in agent whose turn follows `person`'s step, as the Slack app
     * finds it: on an open request one person holds both roles of, the
     * stand-in named for the role the rule gives (`agents`, as the Slack
     * app's builderAgentAs and requesterAgentAs). Null when none follows,
     * including when no one is named for the role or the one named isn't a
     * stand-in for it. `point` is what the step raised, if anything.
     */
    async standInAfter(
      person: Person,
      id: string,
      agents: { builderAs: string; requesterAs: string },
      point?: DiscussionPoint,
    ): Promise<
      { stored: Stored; standIn: Person; point?: DiscussionPoint } | null
    > {
      const stored = await load(person, id);
      const { request } = stored;
      if (request.status === "draft" || isClosed(request)) return null;
      const people = await store.allPeople();
      if (!heldByOnePerson(request, people)) return null;
      const role = standInRole(request.status, point ?? currentPoint(request));
      const as = (role === "builder" ? agents.builderAs : agents.requesterAs)
        .trim().toLowerCase();
      const standIn = as
        ? people.find((p) => p.email === as && p.standIn === role)
        : undefined;
      return standIn ? { stored, standIn, point } : null;
    },

    /**
     * The request `person` runs the Capture app's catch-up on: only its
     * owner, the one person who holds both roles, runs it (ADR-0024).
     */
    async catchUp(person: Person, id: string): Promise<Stored> {
      const stored = await load(person, id);
      const { request } = stored;
      if (request.outcomeOwnerId !== person.userId) {
        const owner = (await store.allPeople()).find((p) =>
          p.userId === request.outcomeOwnerId
        );
        throw new DomainError(
          "not_allowed",
          `Only ${
            owner?.name ?? "the request's owner"
          }, the request's owner, runs its catch-up.`,
        );
      }
      return stored;
    },

    /**
     * Who is signed in to swamp serve as `principal`, by the people list.
     * Anyone not on it, or on it without that login, is refused.
     */
    async signedIn(principal: string): Promise<Person> {
      const person = principal.startsWith("user:")
        ? (await store.allPeople()).find((p) =>
          p.principal === principal && !p.standIn
        )
        : undefined;
      if (!person) {
        throw new DomainError(
          "not_allowed",
          principal.startsWith("user:")
            ? `${principal} isn't anyone in Capture's people list, so it can't take steps here. Ask whoever runs Capture to set it on you with update_person principal=${principal}.`
            : "Capture can't tell who you are: sign in to swamp serve to take steps here.",
        );
      }
      return person;
    },

    /**
     * Logs a request. `requester`, when given, is the person who asked: they
     * own it, and it records that `as` logged it for them. The idempotency
     * key is still the logger's, so a retry gives the same request.
     */
    async create(
      as: string,
      input: Omit<NewRequest, "id">,
      idempotencyKey?: string,
      requester?: string,
    ): Promise<{ stored: Stored; created: boolean }> {
      const person = await actor(as);
      const owner = requester ? await actor(requester) : person;
      const { next } = await numberRequests();
      if (idempotencyKey !== undefined) {
        const earlier = (await store.allRequests()).find((s) =>
          s.idempotencyKeys.some((k) =>
            k.userId === person.userId && k.key === idempotencyKey
          )
        );
        if (earlier) return { stored: earlier, created: false };
      }
      const at = clock();
      const id = newId();
      // What was asked as, or else its title, is what Search is asked about.
      const search = await askSearch?.(
        input.phrase?.trim() || input.title,
        `capture:${id}`,
        at,
      );
      // Trimmed as they will be stored, so one Search finds too isn't
      // listed twice (#75).
      const given = (input.candidateExtensions ?? []).map((name) =>
        name.trim()
      );
      // A name that can't be a candidate is left out, so nothing Search
      // answers stops the request being logged.
      const found = (search?.found ?? []).map((f) => f.name.trim())
        .filter((name) =>
          name.length > 0 && name.length <= 200 && !given.includes(name)
        );
      const request = createRequest(
        {
          ...input,
          id,
          candidateExtensions: [...given, ...found].slice(0, 50),
        },
        owner,
        at,
        {
          userId: person.userId,
          name: person.name,
          email: person.email,
          sourceRef: idempotencyKey ?? null,
        },
        newSpecKind,
      );
      const stored: Stored = {
        request: search ? { ...request, registrySearch: search } : request,
        version: 1,
        idempotencyKeys: idempotencyKey === undefined
          ? []
          : [{ userId: person.userId, key: idempotencyKey }],
        before: null,
        legacy: null,
        number: next,
      };
      await store.saveRequest(stored);
      return { stored, created: true };
    },

    async get(as: string, id: string): Promise<Stored> {
      return load(await actor(as), id);
    },

    async list(
      as: string,
      query: {
        scope: "mine" | "available" | "shared";
        status?: RequestStatus;
        changedSince?: string;
        max: number;
      },
    ): Promise<{ items: Stored[]; truncated: boolean }> {
      const person = await actor(as);
      if (query.scope === "available" && !person.isBuilder) {
        throw new DomainError(
          "not_allowed",
          "Only builders can browse requests to join.",
        );
      }
      // Every request but drafts, which a builder may already read one by one
      // (canRead): what a Reservoir sender sends to the hub (ADR-0040).
      if (query.scope === "shared" && !person.isBuilder) {
        throw new DomainError(
          "not_allowed",
          "Only builders can list every shared request.",
        );
      }
      const found = (await store.allRequests())
        .filter(({ request }) => {
          const on = roleOf(request, person.userId) !== undefined;
          const inScope = query.scope === "mine"
            ? on
            : query.scope === "shared"
            ? request.status !== "draft"
            : !on && OPEN.includes(request.status);
          return inScope &&
            (query.status === undefined || request.status === query.status) &&
            (query.changedSince === undefined ||
              Date.parse(request.updatedAt) > Date.parse(query.changedSince));
        })
        .sort(newestFirst);
      return {
        items: found.slice(0, query.max),
        truncated: found.length > query.max,
      };
    },

    /**
     * How many requests the person acting is on are in `stage`, or in each
     * stage (#925). Reads every request, with no limit, and saves nothing.
     */
    async count(as: string, stage?: RequestStatus): Promise<RequestCount> {
      const person = await actor(as);
      const statuses = (await store.allRequests())
        .filter(({ request }) => roleOf(request, person.userId) !== undefined)
        .map(({ request }) => request.status);
      return countByStage(statuses, stage);
    },

    editDetails: (as: string, id: string, details: RequestDetails) =>
      mutate(as, id, (r, p, at) => editDetails(r, p, details, at)),
    submit: (as: string, id: string) =>
      mutate(as, id, (r, p, at) => submit(r, p, at)),
    withdraw: (as: string, id: string, reason: string) =>
      mutate(as, id, (r, p, at) => withdraw(r, p, reason, at)),
    startBuilding: (as: string, id: string) =>
      mutate(as, id, (r, p, at) => startBuilding(r, p, at)),
    recordRouterTest: (
      as: string,
      id: string,
      test: Parameters<typeof recordRouterTest>[2],
    ) => mutate(as, id, (r, p, at) => recordRouterTest(r, p, test, at)),
    recordDelivery: (
      as: string,
      id: string,
      delivery: Parameters<typeof recordDelivery>[2],
    ) => mutate(as, id, (r, p, at) => recordDelivery(r, p, delivery, at)),
    recordAcceptanceTest: (
      as: string,
      id: string,
      test: Parameters<typeof recordAcceptanceTest>[2],
    ) => mutate(as, id, (r, p, at) => recordAcceptanceTest(r, p, test, at)),
    decline: (as: string, id: string, reason: string) =>
      mutate(as, id, (r, p, at) => decline(r, p, reason, at)),

    /** Any builder may close a repeat, including a draft they can't read otherwise. */
    async closeAsDuplicate(
      as: string,
      id: string,
      of: string,
    ): Promise<Stored> {
      const person = await actor(as);
      const visible = async (ref: string) => {
        const found = await find(ref);
        if (found && (person.isBuilder || canRead(found.request, person))) {
          return found;
        }
        throw new DomainError(
          "not_found",
          `There is no request ${ref}, or it isn't shared with you.`,
        );
      };
      const stored = await visible(id);
      const target = await visible(of);
      const saved = {
        ...stored,
        request: closeAsDuplicate(
          stored.request,
          target.request,
          person,
          clock(),
        ),
        version: stored.version + 1,
      };
      await store.saveRequest(saved);
      return saved;
    },
    /**
     * The requests that may already ask for `text`. A builder searches every
     * request, drafts included, as a builder may close any of them as a
     * duplicate; anyone else searches the requests they can read.
     */
    async similar(
      as: string,
      text: string,
      options: { sourceRef?: string; max?: number },
    ): Promise<
      { matches: SimilarRequest[]; searchedAt: string; searchedBy: string }
    > {
      const person = await actor(as);
      const all = (await store.allRequests()).filter((s) =>
        person.isBuilder || canRead(s.request, person)
      );
      return {
        matches: similarRequests(text, all, options),
        searchedAt: clock(),
        searchedBy: person.email,
      };
    },

    /**
     * Any builder may add a requester, including to a draft they can't read
     * otherwise. `changed` is false when it was there already.
     */
    addRequester: (
      as: string,
      id: string,
      input: Parameters<typeof addRequester>[2],
    ) =>
      changeRequesters(
        as,
        id,
        (r, p, at) => addRequester(r, p, input, at),
      ),

    /** Takes away the requester added from `sourceRef`, as addRequester's people may. */
    removeRequester: (as: string, id: string, sourceRef: string) =>
      changeRequesters(
        as,
        id,
        (r, p, at) => removeRequester(r, p, sourceRef, at),
      ),

    /**
     * One of the outcome owner's steps, taken by the agent acting for them
     * (Quick Agree). The agent need not be on the request.
     */
    async onBehalf(
      as: string,
      id: string,
      step: "submit" | "agree" | "withdraw",
      rule: string,
      version?: number,
    ): Promise<{ stored: Stored; document: OutcomeSpecV1 | null }> {
      const agent = await actor(as);
      const stored = await find(id);
      const owner = stored && agent.actsFor &&
        (await store.allPeople()).find((p) =>
          p.userId === stored.request.outcomeOwnerId
        );
      // A request of someone it doesn't act for answers as missing, so the
      // agent learns neither that it exists nor whose it is.
      if (
        !stored || !owner ||
        (owner.email !== agent.actsFor && !canRead(stored.request, agent))
      ) {
        throw new DomainError(
          "not_found",
          `There is no request ${id}, or it isn't shared with you.`,
        );
      }
      const at = clock();
      let next: Request;
      if (step === "submit") {
        next = quickSubmit(stored.request, agent, owner, rule, at);
      } else if (step === "withdraw") {
        next = quickWithdraw(stored.request, agent, owner, rule, at);
      } else {
        const v = version ?? latestSpecification(stored.request)?.version ?? 0;
        const spec = stored.request.specifications.find((s) => s.version === v);
        const weekAgo = new Date(Date.parse(at) - 7 * 86_400_000)
          .toISOString();
        const all = (await store.allRequests()).map((s) => s.request);
        next = quickAgree(
          stored.request,
          agent,
          owner,
          {
            version: v,
            specHash: spec ? await sha256(specHashInput(spec.content)) : "",
          },
          deps.quickAgree ?? { maxRisk: "off", perWeek: 0, pauseAt: 0 },
          {
            agreedThisWeek: all.flatMap((r) => r.transitions)
              .filter((t) => t.onBehalf && t.to === "agreed" && t.at >= weekAgo)
              .length,
            waiting: all.filter((r) => r.status === "agreed").length,
          },
          rule,
          at,
        );
      }
      const saved = { ...stored, request: next, version: stored.version + 1 };
      await store.saveRequest(saved);
      return {
        stored: saved,
        document: step === "agree"
          ? toOutcomeSpecV1(
            next,
            next.updatedAt,
            `${appUrl}/requests/${next.id}`,
          )
          : null,
      };
    },

    /**
     * The weekly triage, by the Quick Agree agent `as`, of the drafts of the
     * person it acts for: plans it, and with `apply` takes each step with
     * act_for's rules. A step Capture refuses is reported, not retried.
     */
    async triage(
      as: string,
      options: Omit<TriageOptions, "now">,
      apply: boolean,
    ): Promise<
      { plan: TriagePlan; refused: { id: string; reason: string }[] }
    > {
      const agent = await actor(as);
      const owner = agent.actsFor &&
        (await store.allPeople()).find((p) => p.email === agent.actsFor);
      if (!owner) {
        throw new DomainError(
          "not_allowed",
          `${agent.name} acts for nobody in the people list. Set actsFor on them with update_person first.`,
        );
      }
      const at = clock();
      const plan = planTriage(await store.allRequests(), owner.userId, {
        ...options,
        now: at,
        canRead: (r) => canRead(r, owner),
      });
      const refused: { id: string; reason: string }[] = [];
      if (!apply) return { plan, refused };
      for (const a of plan.actions) {
        try {
          const stored = await store.getRequest(a.id);
          const of = a.of && (await store.getRequest(a.of.id));
          const gone = !stored ? a : a.of && !of ? a.of : undefined;
          if (gone || !stored) {
            refused.push({
              id: a.id,
              reason: `#${
                gone?.number ?? "?"
              } is gone since the plan was made.`,
            });
            continue;
          }
          const next = a.step === "withdraw"
            ? quickWithdraw(stored.request, agent, owner, a.rule, at)
            : quickCloseAsDuplicate(
              stored.request,
              (of as Stored).request,
              agent,
              owner,
              a.rule,
              at,
            );
          await store.saveRequest({
            ...stored,
            request: next,
            version: stored.version + 1,
          });
        } catch (e) {
          if (!(e instanceof DomainError)) throw e;
          refused.push({ id: a.id, reason: e.message });
        }
      }
      return { plan, refused };
    },

    /**
     * Undoes a withdrawal Quick Agree made. The agent that withdrew a request may reopen it without being on it;
     * reopen() decides, and anyone else who can't read it finds nothing.
     */
    async reopen(as: string, id: string): Promise<Stored> {
      const person = await actor(as);
      const stored = await find(id);
      if (
        !stored ||
        !(canRead(stored.request, person) ||
          stored.request.transitions.at(-1)?.by === person.userId)
      ) {
        throw new DomainError(
          "not_found",
          "There is no such request, or it isn't shared with you.",
        );
      }
      const next = reopen(stored.request, person, clock());
      const saved = { ...stored, request: next, version: stored.version + 1 };
      await store.saveRequest(saved);
      return saved;
    },

    propose: (as: string, id: string) =>
      mutate(as, id, (r, p, at) => propose(r, p, at)),
    requestChanges: (as: string, id: string, note: string) =>
      mutate(as, id, (r, p, at) => requestChanges(r, p, note, at)),
    revise: (as: string, id: string) =>
      mutate(as, id, (r, p, at) => revise(r, p, at)),
    transferOwnership: async (as: string, id: string, email: string) => {
      const to = await personByEmail(email);
      if (!to) {
        // Checked after the owner can see the request, so the answer leaks nothing.
        await load(await actor(as), id);
        throw new DomainError(
          "not_found",
          `${email} isn't in Capture's people list yet. Add them with add_person, then hand the request to them.`,
        );
      }
      return mutate(as, id, (r, p, at) => transferOwnership(r, p, to, at));
    },
    join: (as: string, id: string) =>
      mutate(as, id, (r, p, at) => joinAsBuilder(r, p, at)),

    async invite(
      as: string,
      id: string,
      { email, role }: { email: string; role: Exclude<Role, "outcome_owner"> },
    ): Promise<{ stored: Stored; participant: Participant }> {
      const invitee = await personByEmail(email);
      if (!invitee) {
        // Checked after the inviter can see the request, so the answer leaks nothing.
        await load(await actor(as), id);
        throw new DomainError(
          "not_found",
          `${email} isn't in Capture's people list yet. Add them with add_person, then invite them.`,
        );
      }
      const stored = await mutate(
        as,
        id,
        (r, p, at) => inviteParticipant(r, p, invitee, role, at),
      );
      return {
        stored,
        participant: stored.request.participants.find((p) =>
          p.userId === invitee.userId
        )!,
      };
    },

    /** By the email they joined with, so it works for someone since dropped from the people list. */
    removeParticipant: (as: string, id: string, email: string) =>
      mutate(as, id, (r, p, at) => {
        const wanted = email.trim().toLowerCase();
        const leaving = r.participants.find((x) =>
          x.email.toLowerCase() === wanted
        );
        if (!leaving) {
          throw new DomainError("not_found", `${email} isn't on this request.`);
        }
        return removeParticipant(r, p, leaving.userId, at);
      }),

    async postMessage(
      as: string,
      id: string,
      input: { kind: Message["kind"]; body: string },
    ): Promise<{ stored: Stored; message: Message }> {
      const messageId = newId();
      const stored = await mutate(
        as,
        id,
        (r, p, at) => postMessage(r, p, { ...input, id: messageId }, at),
      );
      return {
        stored,
        message: stored.request.messages.find((m) => m.id === messageId)!,
      };
    },

    async resolveQuestion(
      as: string,
      id: string,
      messageId: string,
      resolutionMessageId: string | null,
    ): Promise<{ stored: Stored; message: Message }> {
      const stored = await mutate(
        as,
        id,
        (r, p, at) => resolveQuestion(r, p, messageId, resolutionMessageId, at),
      );
      return {
        stored,
        message: stored.request.messages.find((m) => m.id === messageId)!,
      };
    },

    /** `ifMatch` is the specification ETag the editor read; null skips the check. */
    editSpecification: (
      as: string,
      id: string,
      { content, basedOnMessageIds }: {
        content: SpecificationContent;
        basedOnMessageIds: string[];
      },
      ifMatch: string | null,
    ) =>
      mutate(as, id, (r, p, at) => {
        if (ifMatch !== null && ifMatch !== specificationEtag(r)) {
          throw new DomainError(
            "invalid_state",
            "The specification has changed since you opened it. Read it again, then make your change again.",
          );
        }
        return editSpecification(r, p, content, basedOnMessageIds, at);
      }),

    /**
     * A revised spec and why, proposed in one step. The spec is `content`, or
     * the `specification` part of an outcome-spec/v1 document `outcomeSpec`
     * for this request; `basedOnVersion` defaults to that document's version.
     */
    reviseSpecification: (
      as: string,
      id: string,
      { content, outcomeSpec, reason, basedOnVersion }: {
        content?: SpecificationContent;
        outcomeSpec?: unknown;
        reason: string;
        basedOnVersion?: number;
      },
    ) =>
      mutate(as, id, (r, p, at) => {
        if ((content === undefined) === (outcomeSpec === undefined)) {
          throw new DomainError(
            "invalid_input",
            "Give the revised spec as either specification or outcomeSpec, not both.",
          );
        }
        let spec = content;
        let from = basedOnVersion;
        if (outcomeSpec !== undefined) {
          const doc = OutcomeSpecV1Schema.safeParse(outcomeSpec);
          if (!doc.success) {
            throw new DomainError(
              "invalid_input",
              `That isn't an outcome-spec/v1 document: ${
                doc.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`)
                  .join(" ")
              }`,
            );
          }
          if (doc.data.request.id !== r.id) {
            throw new DomainError(
              "invalid_input",
              `That outcome spec is for request ${doc.data.request.id}, not this one (${r.id}).`,
            );
          }
          // Only the content: its version, summary and agreement stay behind.
          spec = SpecificationContentSchema.parse(doc.data.specification);
          from ??= doc.data.specification.version;
        }
        if (from === undefined) {
          throw new DomainError(
            "invalid_input",
            "Say which version the change starts from, with basedOnVersion.",
          );
        }
        return reviseSpecification(
          r,
          p,
          { content: spec!, reason, basedOnVersion: from },
          at,
        );
      }),

    /** The prompt for a reviewer of the spec up for agreement, and its version. */
    async reviewPrompt(
      as: string,
      id: string,
    ): Promise<{ stored: Stored; version: number; prompt: string }> {
      const person = await actor(as);
      const stored = await load(person, id);
      const version = reviewVersion(stored.request, person);
      return { stored, version, prompt: reviewPrompt(stored.request) };
    },

    /**
     * What a stand-in agent is asked now, and about which point; it takes
     * the point from where the discussion is when none is given. Refused
     * unless the rule gives this stand-in a turn.
     */
    async standInPrompt(
      as: string,
      id: string,
      point?: DiscussionPoint,
    ): Promise<
      {
        stored: Stored;
        standIn: StandInRole;
        point: DiscussionPoint;
        prompt: string;
      }
    > {
      const { stored, standIn, at } = await standInTurn(as, id, point);
      const all = await store.allRequests();
      return {
        stored,
        standIn: standIn.standIn!,
        point: at,
        prompt: standInPrompt(
          stored.request,
          standIn,
          at,
          possibleDuplicates(stored.request, all),
        ),
      };
    },

    /** A stand-in agent's turn, joining the request first if it isn't on it. */
    async recordStandInTurn(
      as: string,
      id: string,
      turn: StandInTurn,
      point?: DiscussionPoint,
    ): Promise<Stored> {
      const { stored, standIn } = await standInTurn(as, id, point);
      const next = recordStandInTurn(
        stored.request,
        standIn,
        turn,
        { newId },
        clock(),
      );
      if (next === stored.request) return stored;
      const saved = { ...stored, request: next, version: stored.version + 1 };
      await store.saveRequest(saved);
      return saved;
    },

    /** `version`, when given, is the one reviewed; a newer one refuses it. */
    recordReview: (
      as: string,
      id: string,
      review: Review,
      version?: number,
    ) =>
      mutate(
        as,
        id,
        (r, p, at) => recordReview(r, p, review, { newId, version }, at),
      ),

    /** Agreeing is the hand-off: it gives the outcome spec, as of agreeing. */
    async agree(
      as: string,
      id: string,
      version: number,
    ): Promise<{ stored: Stored; document: OutcomeSpecV1 }> {
      const stored = await mutate(as, id, async (r, p, at) => {
        // An unknown version is refused by agree() as not the one up for agreement.
        const spec = r.specifications.find((s) => s.version === version);
        return agree(r, p, {
          version,
          specHash: spec ? await sha256(specHashInput(spec.content)) : "",
        }, at);
      });
      return {
        stored,
        document: toOutcomeSpecV1(
          stored.request,
          stored.request.updatedAt,
          `${appUrl}/requests/${stored.request.id}`,
        ),
      };
    },

    async export(
      as: string,
      id: string,
      format: ExportFormat,
    ): Promise<{ stored: Stored; document: OutcomeSpecV1 | string }> {
      const stored = await mutate(
        as,
        id,
        (r, p, at) => recordExport(r, p, format, at),
      );
      // The request's page: the viewer serves it at this path.
      const doc = toOutcomeSpecV1(
        stored.request,
        stored.request.updatedAt,
        `${appUrl}/requests/${stored.request.id}`,
      );
      return {
        stored,
        document: format === "markdown" ? toMarkdown(doc) : doc,
      };
    },

    /**
     * Records a build-result/v1 or /v2 against the request its `source.url` names,
     * which is the page the outcome spec gave. `raw` is the parsed JSON.
     */
    async recordBuildResult(as: string, raw: unknown): Promise<Stored> {
      const parsed = parseBuildResult(raw);
      if (!parsed.ok) {
        throw new DomainError(
          "invalid_input",
          `That isn't a build-result/v1 or /v2: ${parsed.problems.join(" ")}`,
        );
      }
      const { result } = parsed;
      if (!result.source) {
        throw new DomainError(
          "invalid_input",
          "The build result has no source, so Capture can't tell which request it was built for.",
        );
      }
      // A request it can't find is answered as one the person can't see.
      const id = requestIdOf(result.source.url);
      if (id === null) {
        throw new DomainError(
          "invalid_input",
          `The build result is for ${result.source.url}, which isn't a request page: requests here are at ${appUrl}/requests/<id>.`,
        );
      }
      return await mutate(
        as,
        id,
        (r, p, at) => recordBuildResult(r, p, result, at),
      );
    },

    /**
     * Everything Capture holds, for moving it to another repository. It is
     * not a read as one person, so sharing doesn't limit it.
     */
    async exportSnapshot(): Promise<Snapshot> {
      const requests = await store.allRequests();
      return {
        format: "capture-snapshot/v1",
        exportedAt: clock(),
        people: await store.allPeople(),
        requests: requests.sort((a, b) =>
          (a.number ?? Infinity) - (b.number ?? Infinity)
        ),
      };
    },

    /**
     * Adds what isn't here yet: a person by email or id, a request by id,
     * keeping its number unless one here has it. Then numbers what has no
     * number. Safe to run again.
     */
    async importSnapshot(snapshot: Snapshot): Promise<ImportCounts> {
      const parsed = SnapshotSchema.safeParse(snapshot);
      if (!parsed.success) {
        throw new DomainError(
          "invalid_input",
          `That isn't a capture-snapshot/v1 file: ${parsed.error.message}`,
        );
      }
      const counts: ImportCounts = {
        peopleAdded: 0,
        peopleSkipped: 0,
        loginsDropped: 0,
        loginsCarried: 0,
        requestsAdded: 0,
        requestsSkipped: 0,
        requestsNumbered: 0,
      };
      const people = await store.allPeople();
      for (const incoming of parsed.data.people) {
        const email = incoming.email.trim().toLowerCase();
        if (
          people.some((p) => p.email === email || p.userId === incoming.userId)
        ) {
          counts.peopleSkipped++;
          continue;
        }
        // A login is one person's, and never a stand-in's, so one already
        // held here stays with its holder and the newcomer comes in without it.
        const { principal, ...rest } = incoming;
        const keeps = principal !== undefined && !incoming.standIn &&
          !people.some((p) => p.principal === principal);
        if (principal !== undefined && !keeps) counts.loginsDropped++;
        if (keeps) counts.loginsCarried++;
        const person: Person = {
          ...rest,
          email,
          ...(keeps && { principal }),
        };
        await store.savePerson(person);
        people.push(person);
        counts.peopleAdded++;
      }
      const taken = new Set(
        (await store.allRequests()).map((s) => s.number),
      );
      const adding: Stored[] = [];
      for (const incoming of parsed.data.requests) {
        if (
          await store.getRequest(incoming.request.id) ||
          adding.some((s) => s.request.id === incoming.request.id)
        ) {
          counts.requestsSkipped++;
          continue;
        }
        // A number already in use here is given out again after the rest.
        const number = taken.has(incoming.number) ? null : incoming.number;
        taken.add(number);
        adding.push({
          ...incoming,
          request: upgradeRequest(incoming.request as unknown as Request),
          number,
        });
        counts.requestsAdded++;
      }
      for (const stored of adding) {
        if (stored.number !== null) await store.saveRequest(stored);
      }
      counts.requestsNumbered = (await numberRequests(adding)).numbered;
      return counts;
    },
  };
}
