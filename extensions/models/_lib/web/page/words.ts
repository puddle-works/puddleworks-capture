// The words the page uses for Capture's codes, the list's groups and the
// history timeline, in one place.
import type {
  ExportFormat,
  Recipe,
  Role,
  SpecificationContent,
} from "../../domain/model.ts";
import type { RequestStatus, WebRequest } from "../../capture/view_types.ts";

export const STATUS: Record<RequestStatus, string> = {
  draft: "Draft",
  discussing: "Being discussed",
  ready_for_agreement: "Ready for agreement",
  agreed: "Agreed",
  building: "Building",
  released: "Released",
  withdrawn: "Withdrawn",
  declined: "Declined",
  duplicate: "Duplicate",
};

/** What the Build section says while no build stands for the agreed version. */
export function noBuildYet(status: RequestStatus): string {
  return status === "building"
    ? "Work has started. No build result has been recorded yet."
    : "Nothing built from the version agreed now yet.";
}

/** How a group of the list is ordered. */
type Order = "oldest" | "newest" | "highestNumber";

export interface Group {
  key: string;
  heading: string;
  statuses: RequestStatus[];
  order: Order;
  /** Folded away behind "Show" until opened. */
  folded?: boolean;
}

/** The list's groups, named after your next step, in the order you take them. */
export const GROUPS: Group[] = [
  { key: "inbox", heading: "Inbox", statuses: ["draft"], order: "oldest" },
  {
    key: "in-progress",
    heading: "In progress",
    statuses: ["discussing"],
    order: "highestNumber",
  },
  {
    key: "to-review",
    heading: "To review",
    statuses: ["ready_for_agreement"],
    order: "oldest",
  },
  {
    key: "ready-to-build",
    heading: "Ready to build",
    statuses: ["agreed"],
    order: "oldest",
  },
  {
    key: "building",
    heading: "Building",
    statuses: ["building"],
    order: "newest",
  },
  {
    key: "released",
    heading: "Released",
    statuses: ["released"],
    order: "newest",
  },
  {
    key: "closed",
    heading: "Closed",
    statuses: ["withdrawn", "declined", "duplicate"],
    order: "newest",
    folded: true,
  },
];

/** How many requests each group of the list shows before "Show all". */
export const SHOWN_PER_STAGE = 5;

type Sortable = { number: number | null; updatedAt: string };

const lastUpdatedFirst = (a: Sortable, b: Sortable) =>
  b.updatedAt.localeCompare(a.updatedAt);

/** Highest number first, so a request keeps its place when it changes; unnumbered ones last. */
const highestNumberFirst = (a: Sortable, b: Sortable) =>
  a.number === b.number
    ? lastUpdatedFirst(a, b)
    : (b.number ?? -Infinity) - (a.number ?? -Infinity);

const ORDER: Record<Order, (a: Sortable, b: Sortable) => number> = {
  oldest: (a, b) => a.updatedAt.localeCompare(b.updatedAt),
  newest: lastUpdatedFirst,
  highestNumber: highestNumberFirst,
};

/**
 * A group's requests in its order, split into the first few and the rest. A
 * folded group shows none until opened.
 */
export function splitStage<T extends Sortable>(
  group: Group,
  items: T[],
): { shown: T[]; rest: T[] } {
  const sorted = [...items].sort(ORDER[group.order]);
  const shown = group.folded ? 0 : SHOWN_PER_STAGE;
  return { shown: sorted.slice(0, shown), rest: sorted.slice(shown) };
}

const BADGE: Record<RequestStatus, string> = {
  draft: "draft",
  discussing: "active",
  ready_for_agreement: "review",
  agreed: "delivered",
  building: "active",
  released: "delivered",
  withdrawn: "closed",
  declined: "closed",
  duplicate: "closed",
};

/** A request's title with its number before it, as people refer to it: "#12 Stock counts". */
export function numbered(
  request: { number: number | null; title: string },
): string {
  return request.number === null
    ? request.title
    : `#${request.number} ${request.title}`;
}

export function badgeClass(status: RequestStatus): string {
  return `badge badge-${BADGE[status]}`;
}

export const ROLE: Record<Role, string> = {
  outcome_owner: "Outcome owner",
  builder: "Builder",
  observer: "Observer",
  reviewer: "Reviewer",
};

export const FORMAT: Record<ExportFormat, string> = {
  "outcome-spec/v1+json": "Outcome spec (JSON)",
  markdown: "Markdown",
};

const when = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

/** "22 Oct 2026, 3:04 pm" */
export function formatTime(iso: string): string {
  return when.format(new Date(iso));
}

const count = new Intl.NumberFormat("en-GB");

/** 3901697 as "3,901,697". */
export function formatCount(n: number): string {
  return count.format(n);
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

const SHAPE: Record<Recipe["pieces"][number]["shape"], string> = {
  int: "a number",
  repo: "a repo",
  word: "a word",
};

/** The pieces a recipe takes from the phrase, as "weeks (a number)". */
export function pieceLabels(pieces: Recipe["pieces"]): string[] {
  return pieces.map((p) => `${p.name} (${SHAPE[p.shape]})`);
}

/** One part of a spec that changed between two versions: the lines it lost and gained. */
export interface SpecChange {
  section: string;
  removed: string[];
  added: string[];
}

/** Whether it builds a new extension or updates one, or null when the spec doesn't say. */
export function changeWords(c: SpecificationContent): string | null {
  if (!c.change) return null;
  return c.change.kind === "update"
    ? `It updates the published ${c.change.extension}.`
    : "It builds a new extension.";
}

/** "Low risk, small", or null when the spec doesn't say. */
export function riskWords(c: SpecificationContent): string | null {
  if (!c.risk || !c.complexity) return null;
  const risk = c.risk[0].toUpperCase() + c.risk.slice(1);
  return `${risk} risk, ${c.complexity}`;
}

/** Each part of a spec as lines, under the heading the page gives it. */
function specLines(c: SpecificationContent): [string, string[]][] {
  const text = (t: string) => (t.trim() ? [t] : []);
  return [
    ["Problem statement", text(c.problemStatement)],
    ["Desired outcome", text(c.desiredOutcome)],
    ["In scope", c.scope.in],
    ["Out of scope", c.scope.out],
    ["Constraints", c.constraints],
    ["Assumptions", c.assumptions],
    [
      "Acceptance criteria",
      c.acceptanceCriteria.map((a) => `${a.id} ${a.text}`),
    ],
    [
      "Recipe",
      (c.recipe?.examples ?? []).map((e) => `“${e.phrase}”: ${e.answer}`),
    ],
    ["When there is nothing to show", text(c.recipe?.whenEmpty ?? "")],
    ["Taken from the phrase", pieceLabels(c.recipe?.pieces ?? [])],
    ["Extensions to start from", c.recipe?.candidateExtensions ?? []],
    [
      "Reads or writes",
      !c.effects
        ? []
        : c.effects.kind === "read"
        ? ["Only reads"]
        : c.effects.changes.map((x) => `Changes: ${x}`),
    ],
    ["New or an update", changeWords(c) ? [changeWords(c)!] : []],
    ["Risk and size", riskWords(c) ? [riskWords(c)!] : []],
    ["Security", c.security ?? []],
    ["Approvers", c.approvers ?? []],
    ["Environment", text(c.environment ?? "")],
    ["Operational expectations", c.operationalExpectations ?? []],
  ];
}

/** What changed from `before` to `after`, part by part; parts that didn't change are left out. */
export function specChanges(
  before: SpecificationContent,
  after: SpecificationContent,
): SpecChange[] {
  const old = new Map(specLines(before));
  return specLines(after).flatMap(([section, lines]) => {
    const was = old.get(section) ?? [];
    const removed = was.filter((l) => !lines.includes(l));
    const added = lines.filter((l) => !was.includes(l));
    return removed.length || added.length ? [{ section, removed, added }] : [];
  });
}

/** "ready_for_agreement" → "ready for agreement" */
export const words = (code: string) => code.replaceAll("_", " ");

export interface HistoryEntry {
  label: string;
  by: string;
  at: string;
  note: string | null;
}

const ACTION: Record<string, string> = {
  submit: "Submitted for discussion",
  propose: "Proposed for agreement",
  requestChanges: "Sent back for changes",
  revise: "Reopened to revise",
  withdraw: "Request withdrawn",
  decline: "Request declined",
  build: "Building",
  release: "Released",
  import: "Imported",
  editDetails: "Details changed",
  closeAsDuplicate: "Closed as a duplicate",
  transferOwnership: "Handed to a new outcome owner",
  reopen: "Reopened after Quick Agree withdrew it",
};

/** Every state change or change to the details, who made it and when, after the request was raised. */
export function historyEntries(request: WebRequest): HistoryEntry[] {
  // The first owner handed it on, if anyone did; only an owner can.
  const firstOwner = request.transitions.find((t) =>
    t.action === "transferOwnership"
  )?.byName;
  const logged = request.loggedBy;
  const raised: HistoryEntry = {
    label: "Raised",
    by: firstOwner ?? request.outcomeOwner.name,
    at: request.createdAt,
    note: logged &&
      `Logged by ${logged.name}${
        logged.sourceRef ? ` from ${logged.sourceRef}` : ""
      }.`,
  };
  const exportedAs = (e: WebRequest["exports"][number]) =>
    `Exported as ${FORMAT[e.format]} (version ${e.specVersion})`;
  const changes = request.transitions.map((t) => {
    let label = ACTION[t.action] ?? t.action;
    if (t.action === "agree") {
      const agreement = request.agreements.find((a) => a.agreedAt === t.at);
      label = agreement
        ? `Agreed to version ${agreement.specVersion}`
        : "Agreed";
    }
    if (t.action === "build" || t.action === "release") {
      // Recording the build result made the change, at the same moment; a
      // router test releases the build recorded before it.
      const b = request.buildResults.findLast((b) =>
        t.action === "release" ? b.recordedAt <= t.at : b.recordedAt === t.at
      );
      if (b && t.action === "build") {
        label = "buildRef" in b.result
          ? `Building from ${b.result.buildRef}`
          : `Delivered ${b.result.published.version}`;
      }
      if (b?.result.published && t.action === "release") {
        label = "extension" in b.result
          ? `Released ${b.result.extension} ${b.result.published.version}`
          : `Released ${b.result.published.version}`;
      }
    }
    if (t.action === "reopen" && t.from === "duplicate") {
      label = "Reopened after Quick Agree closed it as a duplicate";
    }
    if (t.action === "closeAsDuplicate" && request.duplicateOf) {
      label = `Closed as a duplicate of ${numbered(request.duplicateOf)}`;
    }
    if (t.action === "export") {
      const exported = request.exports.find((e) => e.exportedAt === t.at);
      label = exported ? exportedAs(exported) : "Exported";
    }
    // An agent's step for the owner (Quick Agree) names both: the owner it
    // acted for then, who stays on the request after a transfer.
    const of = t.onBehalf &&
      (request.participants.find((p) => p.userId === t.onBehalf!.of)?.name ??
        request.outcomeOwner.name);
    const by = t.onBehalf ? `${t.onBehalf.agentName} for ${of}` : t.byName;
    return { label, by, at: t.at, note: t.note };
  });
  // An export once moved the status, so older ones are transitions too.
  const exports = request.exports
    .filter((e) =>
      !request.transitions.some((t) =>
        t.action === "export" && t.at === e.exportedAt
      )
    )
    .map((e) => ({
      label: exportedAs(e),
      by: e.exportedByName,
      at: e.exportedAt,
      note: null,
    }));
  // A build that gained examples under its own label changed no status, so
  // it has no transition; it comes before a release it made (#166).
  const examplesAdded = request.buildResults
    .filter((b) => b.addsExamples && b.result.published)
    .map((b) => ({
      label: `Examples added to the build of ${b.result.published!.version}`,
      by: b.recordedByName,
      at: b.recordedAt,
      note: null,
    }));
  return [
    raised,
    ...[...examplesAdded, ...changes, ...exports].sort((a, b) =>
      a.at.localeCompare(b.at)
    ),
  ];
}
