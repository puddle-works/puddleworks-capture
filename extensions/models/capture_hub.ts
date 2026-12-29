/**
 * @puddleworks/capture/hub — Reservoir's request cache on a swamp serve hub.
 *
 * Each machine that runs Capture sends what changed in its request list
 * (`capture-request-list/v1`) to `receive`, through the hub's
 * `@puddleworks/capture-hub-receive` workflow, which passes the run's own
 * login (`run.initiatedBy`) as `by`. The machine's name is that login without
 * `user:`, never an input, and a list sent for another machine is refused.
 * The hub keeps the latest copy of each request, keyed on machine and request
 * id, and changes nothing on any machine. `list` shows the combined list, with
 * each request's machine and its number there ("mac-desk #12"), and flags
 * likely repeats across machines. See ADR-0034, ADR-0038 and ADR-0040.
 *
 * Requests on the hub are read only: people act on a request on its own
 * machine. swamp runs one method at a time on a behavior, so two sends at once
 * never lose a write.
 *
 * @module
 */
import { z } from "npm:zod@4.6.7";
import { REQUEST_STATUSES } from "./_lib/domain/model.ts";
import { titleSimilarity } from "./_lib/domain/stand_in.ts";

export const ROW_FORMAT = "puddleworks.dev/capture-hub-row/v1";
export const RESULT_FORMAT = "puddleworks.dev/capture-hub-result/v1";
const LIST_FORMAT = "puddleworks.dev/capture-request-list/v1";
export const ROW_SPEC = "row";

const MachineName = z.string().regex(
  /^[a-z0-9][a-z0-9._-]{0,63}$/,
  "Use 1 to 64 lower-case letters, digits, '.', '_' or '-', starting with a letter or digit.",
);
const By = z.string().min(1).max(200).describe(
  "Who is acting: the hub's capture-hub-* workflows pass the run's login (run.initiatedBy).",
);
const Time = z.iso.datetime({ offset: true });
/** The most a sent list may hold, as JSON: far above Capture's scale. */
export const MAX_LIST_CHARS = 10_000_000;
const Bool = z.preprocess(
  (v) => (v === "true" ? true : v === "false" || v === "" ? false : v),
  z.boolean().default(false),
);

// Extra fields a sender adds are dropped, never saved (z.object strips them).

/** One person on a request, as the sender reads them. */
const PersonSchema = z.object({
  email: z.string().min(1).max(320),
  name: z.string().max(200).optional(),
  roles: z.array(z.string().max(40)).max(10).default([]),
});

/** One request summary in a sent list: capture-request-list/v1's guaranteed fields, plus people. */
const ItemSchema = z.object({
  // Checked with the list (SentListSchema), which can say which item it is.
  id: z.string(),
  number: z.number().int().positive().nullable(),
  title: z.string().max(500),
  status: z.enum(REQUEST_STATUSES),
  updatedAt: Time,
  agreedVersion: z.number().int().positive().nullable(),
  agreedAt: Time.nullable(),
  people: z.array(PersonSchema).max(200).optional(),
});

/**
 * Printable ASCII only: TextEncoder turns any lone surrogate into U+FFFD, so
 * two such ids would share one row name (CAP-L5).
 */
const ID = /^[\x21-\x7e]{1,100}$/;

/**
 * Why an item's id is refused, naming the item by its place in the list and
 * its request number, and its id only when every character is printable.
 */
function idRefusal(index: number, item: { id: string; number: number | null }) {
  const id = item.id;
  const shown = !/^[\x20-\x7e]*$/.test(id)
    ? "its id isn't shown, as it holds characters that aren't printable ASCII"
    : id.length > 100
    ? `its id starts ${
      JSON.stringify(id.slice(0, 40))
    } and is ${id.length} characters long`
    : `its id is ${JSON.stringify(id)}`;
  const request = item.number === null ? "" : ` (request #${item.number})`;
  return `Item ${
    index + 1
  } in the list${request} can't be taken: ${shown}. An id must be 1 to 100 printable ASCII characters, with no spaces.`;
}

/** What a machine sends: one capture-request-list/v1 document. */
const SentListSchema = z.object({
  format: z.literal(LIST_FORMAT),
  items: z.array(ItemSchema).max(5000).superRefine((items, ctx) => {
    items.forEach((item, i) => {
      if (!ID.test(item.id)) {
        ctx.addIssue({
          code: "custom",
          path: [i, "id"],
          message: idRefusal(i, item),
        });
      }
    });
  }),
  truncated: z.boolean(),
});

export const ReceiveArgsSchema = z.object({
  by: By,
  machine: MachineName.describe(
    "The machine the list is from. It must be the run's own login without user:.",
  ),
  list: z.preprocess(
    (v, ctx) => {
      const text = typeof v === "string" ? v : JSON.stringify(v ?? null);
      if (text.length > MAX_LIST_CHARS) {
        ctx.addIssue({
          code: "custom",
          message:
            `A sent list may be at most ${MAX_LIST_CHARS} characters of JSON.`,
        });
        return z.NEVER;
      }
      return typeof v === "string" ? JSON.parse(v) : v;
    },
    SentListSchema,
  ).describe("The machine's request list, as capture-request-list/v1."),
  full: Bool.describe(
    "This list is every request the machine shares. Requests of this machine the hub holds and the list leaves out are marked gone.",
  ),
});
export type ReceiveArgs = z.infer<typeof ReceiveArgsSchema>;

export const ListArgsSchema = z.object({
  by: By,
  machine: z.preprocess(
    (v) => (v === "" ? undefined : v),
    MachineName.optional(),
  ).describe("Only this machine's requests. Leave it out for all."),
  status: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.string().max(40).optional(),
  ).describe("Only requests in this status, such as agreed."),
  max: z.coerce.number().int().min(1).max(1000).default(200),
});
export type ListArgs = z.infer<typeof ListArgsSchema>;

const RowSchema = z.object({
  format: z.literal(ROW_FORMAT),
  machine: z.string(),
  id: z.string(),
  number: z.number().nullable(),
  title: z.string(),
  status: z.string(),
  updatedAt: z.string(),
  agreedVersion: z.number().nullable(),
  agreedAt: z.string().nullable(),
  people: z.array(PersonSchema).nullable(),
  receivedAt: z.string(),
  /** Set when a full send no longer had it: it left the shared list. */
  goneAt: z.string().nullable(),
});
export type Row = z.infer<typeof RowSchema>;

/** A row as list shows it. */
export type ListedRow = Row & {
  /** Machine and number, such as "mac-desk #12". */
  ref: string;
  /** Another machine holds a newer copy of this id: the request moved there. */
  movedTo: string | null;
  /** Refs of requests on other machines whose titles ask for much the same. */
  likelyRepeats: string[];
};

const ResultSchema = z.object({
  format: z.literal(RESULT_FORMAT),
  method: z.enum(["receive", "list"]),
  by: z.string(),
  at: z.string(),
  machine: z.string().nullable(),
  /** receive: how many rows were saved, left as they were, or refused. */
  counts: z.object({
    saved: z.number(),
    unchanged: z.number(),
    refused: z.number(),
    gone: z.number(),
  }).nullable(),
  /** receive: the newest updatedAt the hub now holds for this machine. */
  acknowledged: z.string().nullable(),
  refused: z.array(z.object({ id: z.string(), why: z.string() })),
  items: z.array(z.unknown()),
  text: z.string(),
});
export type Result = z.infer<typeof ResultSchema>;

/**
 * A row's data name: a hash of machine and id, so no two machine and id pairs
 * share one, whatever '-' or other characters they hold (review CAP-H1).
 */
export async function rowName(machine: string, id: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${machine}\0${id}`),
  );
  return `row-${
    [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0"))
      .join("")
  }`;
}

/** The machine a login stands for: user:mac-desk is mac-desk. */
export function machineOf(by: string): string {
  return by.startsWith("user:") ? by.slice(5) : by;
}

const refOf = (r: Row) => `${r.machine} #${r.number ?? "?"}`;
const key = (machine: string, id: string) => `${machine}/${id}`;
const newer = (a: string, b: string) => Date.parse(a) > Date.parse(b);

/** Saves a machine's list into the rows: the pure part of receive. */
export function receive(
  rows: Row[],
  a: ReceiveArgs,
  now: Date,
): { changed: Row[]; result: Omit<Result, "format" | "by" | "at"> } {
  const machine = machineOf(a.by);
  if (a.machine !== machine) {
    throw new Error(
      `Refused: ${a.by} can send only machine ${machine}'s list, not ${a.machine}'s.`,
    );
  }
  if (a.full && a.list.truncated) {
    throw new Error(
      "Refused: a full send must hold every shared request, and this list was cut short (truncated). Raise max and read again.",
    );
  }
  const at = now.toISOString();
  const held = new Map(
    rows.filter((r) => r.machine === machine).map((r) => [r.id, r]),
  );
  const changed: Row[] = [];
  const refused: { id: string; why: string }[] = [];
  let unchanged = 0;
  const sent = new Set<string>();
  for (const item of a.list.items) {
    if (sent.has(item.id)) {
      refused.push({ id: item.id, why: "sent twice in one list" });
      continue;
    }
    sent.add(item.id);
    if (item.status === "draft") {
      refused.push({ id: item.id, why: "drafts stay on their machine" });
      continue;
    }
    const old = held.get(item.id);
    if (old && !old.goneAt && !newer(item.updatedAt, old.updatedAt)) {
      unchanged++;
      continue;
    }
    changed.push({
      format: ROW_FORMAT,
      machine,
      id: item.id,
      number: item.number,
      title: item.title,
      status: item.status,
      updatedAt: item.updatedAt,
      agreedVersion: item.agreedVersion,
      agreedAt: item.agreedAt,
      people: item.people ?? old?.people ?? null,
      receivedAt: at,
      goneAt: null,
    });
  }
  let gone = 0;
  if (a.full) {
    for (const r of held.values()) {
      if (!sent.has(r.id) && !r.goneAt) {
        changed.push({ ...r, goneAt: at });
        gone++;
      }
    }
  }
  const after = new Map(held);
  for (const r of changed) after.set(r.id, r);
  const acknowledged = [...after.values()]
    .filter((r) => !r.goneAt)
    .map((r) => r.updatedAt)
    .reduce<string | null>(
      (m, t) => (m === null || newer(t, m) ? t : m),
      null,
    );
  const saved = changed.length - gone;
  return {
    changed,
    result: {
      method: "receive",
      machine,
      counts: { saved, unchanged, refused: refused.length, gone },
      acknowledged,
      refused,
      items: [],
      text:
        `${machine}: ${saved} saved, ${unchanged} unchanged, ${refused.length} refused, ${gone} gone.`,
    },
  };
}

/** The combined list, newest first, with moves and likely repeats: the pure part of list. */
export function list(
  rows: Row[],
  a: ListArgs,
): Omit<Result, "format" | "by" | "at"> {
  const live = rows.filter((r) => !r.goneAt);
  const newest = new Map<string, Row>();
  for (const r of live) {
    const seen = newest.get(r.id);
    if (!seen || newer(r.updatedAt, seen.updatedAt)) newest.set(r.id, r);
  }
  const shown = live
    .filter((r) => !a.machine || r.machine === a.machine)
    .filter((r) =>
      !a.status || r.status.toLowerCase() === a.status.toLowerCase()
    )
    .sort((x, y) => Date.parse(y.updatedAt) - Date.parse(x.updatedAt));
  const items: ListedRow[] = shown.slice(0, a.max).map((r) => {
    const home = newest.get(r.id)!;
    return {
      ...r,
      ref: refOf(r),
      movedTo: home.machine !== r.machine ? refOf(home) : null,
      likelyRepeats: live
        .filter((o) =>
          o.machine !== r.machine && o.id !== r.id &&
          titleSimilarity(o.title, r.title) >= 0.5
        )
        .map(refOf)
        .slice(0, 5),
    };
  });
  const more = shown.length > items.length
    ? ` (${shown.length - items.length} more left out; raise max)`
    : "";
  return {
    method: "list",
    machine: a.machine ?? null,
    counts: null,
    acknowledged: null,
    refused: [],
    items,
    text: `${shown.length} request${shown.length === 1 ? "" : "s"} from ${
      a.machine ?? "every machine"
    }${more}.`,
  };
}

/** The part of swamp's method context the hub uses. */
export interface HubContext {
  definition: { name: string };
  readModelData(
    modelName: string,
    specName?: string,
  ): Promise<{ attributes?: unknown; content?: unknown }[]>;
  writeResource(
    specName: string,
    name: string,
    data: Record<string, unknown>,
  ): Promise<{ name: string }>;
}

/** Every row, newest copy of each machine and request id. */
export async function readRows(context: HubContext): Promise<Row[]> {
  const rows = new Map<string, Row>();
  for (
    const record of await context.readModelData(
      context.definition.name,
      ROW_SPEC,
    )
  ) {
    let value = record.attributes ?? record.content;
    if (typeof value === "string") {
      try {
        value = JSON.parse(value);
      } catch {
        continue;
      }
    }
    const parsed = RowSchema.safeParse(value);
    if (!parsed.success) {
      if ((value as { format?: unknown } | null)?.format === ROW_FORMAT) {
        throw new Error(
          `A saved row can't be read: ${z.prettifyError(parsed.error)}`,
        );
      }
      continue;
    }
    const r = parsed.data;
    const k = key(r.machine, r.id);
    const seen = rows.get(k);
    if (!seen || r.receivedAt >= seen.receivedAt) rows.set(k, r);
  }
  return [...rows.values()];
}

async function save(
  context: HubContext,
  by: string,
  now: Date,
  changed: Row[],
  result: Omit<Result, "format" | "by" | "at">,
): Promise<{ dataHandles: { name: string }[] }> {
  const handles = [];
  for (const r of changed) {
    handles.push(
      await context.writeResource(ROW_SPEC, await rowName(r.machine, r.id), r),
    );
  }
  const full: Result = {
    format: RESULT_FORMAT,
    by,
    at: now.toISOString(),
    ...result,
  };
  handles.push(
    await context.writeResource("result", `result-${result.method}`, full),
  );
  return { dataHandles: handles };
}

/** The `@puddleworks/capture/hub` model. */
export const model = {
  type: "@puddleworks/capture/hub",
  version: "2026.12.29.1",
  globalArguments: z.object({}),
  upgrades: [
    {
      toVersion: "2026.12.25.1",
      description: "Only the version changed; the hub has no settings.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.27.1",
      description: "Only the version changed; the hub has no settings.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.29.1",
      description: "Only the version changed; the hub has no settings.",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
  ],
  resources: {
    row: {
      description:
        "One machine's copy of one shared request, saved again each time it changes: its number, title, status, agreed version and when, its people, and when the hub received it.",
      schema: RowSchema,
      lifetime: "infinite" as const,
      garbageCollection: 10,
    },
    result: {
      description:
        "A method's answer: for receive, what was saved, refused or marked gone, and the newest change time the hub holds for the machine; for list, the requests.",
      schema: ResultSchema,
      lifetime: "infinite" as const,
      garbageCollection: 20,
    },
  },
  methods: {
    receive: {
      description:
        "Keep the latest copy of each request in a machine's capture-request-list/v1, as the machine that is the run's own login. Refuses another machine's list and drafts; with full, marks requests the list left out as gone.",
      arguments: ReceiveArgsSchema,
      execute: async (a: ReceiveArgs, c: HubContext, now = new Date()) => {
        const { changed, result } = receive(await readRows(c), a, now);
        return save(c, a.by, now, changed, result);
      },
    },
    list: {
      description:
        "List every machine's shared requests, newest change first, each with its machine and number there, where it moved to, and likely repeats on other machines.",
      arguments: ListArgsSchema,
      execute: async (a: ListArgs, c: HubContext, now = new Date()) =>
        save(c, a.by, now, [], list(await readRows(c), a)),
    },
  },
};
