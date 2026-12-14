// The viewer's copy of Capture's data. It reads one requests behavior's data
// with swamp's data query and keeps the latest, so each page load answers
// from memory and the poll only says whether anything changed. Usage records
// are kept for ever, so it reads only the last 8 days' for the list, and a
// request's own when its page is read (#109).
import {
  fromResource,
  recordObject,
  toPerson,
} from "../capture/swamp_store.ts";
import type { Person } from "../domain/model.ts";
import { usageByDay, type UsageRecord } from "../domain/usage.ts";
import type { Stored } from "../capture/ports.ts";
import { toWebRequest, toWebSummary } from "../capture/views.ts";
import type {
  WebOverview,
  WebPerson,
  WebRequest,
} from "../capture/view_types.ts";

export const REQUESTS_TYPE = "@puddleworks/capture/requests";

/** swamp's data query, as the method context gives it. */
export type QueryData = (predicate: string) => Promise<unknown[]>;

/** A behavior name, checked so it can't change the query it is put into. */
const NAME = /^[A-Za-z0-9][A-Za-z0-9_.@\/-]*$/;

export function predicate(
  behavior: string,
  spec: "request" | "person" | "usage",
): string {
  if (!NAME.test(behavior)) {
    throw new Error(`"${behavior}" isn't a behavior name`);
  }
  return `modelType == "${REQUESTS_TYPE}" && modelName == "${behavior}" && specName == "${spec}"`;
}

/** How many days of usage the list reads: its 7, and one more for time zones. */
const LIST_USAGE_DAYS = 8;

/** A time's day where the page runs, as YYYY-MM-DD. */
const localDay = (at: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);

/** The usage records a page can read. */
function readUsage(records: unknown[]): UsageRecord[] {
  return records
    .map((r) => toUsage(recordObject(r as never)))
    .filter((u): u is UsageRecord => u !== null);
}

/** A usage record as saved, or null for one a page can't read. */
function toUsage(data: Record<string, unknown> | null): UsageRecord | null {
  return data && typeof data.requestId === "string" &&
      typeof data.spentAt === "string" && Array.isArray(data.models)
    ? data as unknown as UsageRecord
    : null;
}

/** What makes two reads the same: each item's name and version. */
function fingerprint(records: unknown[]): string {
  return records
    .map((r) => {
      const { name, version } = r as { name?: unknown; version?: unknown };
      return `${name}@${version}`;
    })
    .sort()
    .join(",");
}

export interface CaptureSource {
  /** Reads again; true when something changed since the last read. */
  refresh(): Promise<boolean>;
  overview(): WebOverview;
  /**
   * By id, or by number (12 or #12), with the usage readRequest last read
   * for it, or until then the list's last 8 days.
   */
  request(ref: string): WebRequest | undefined;
  /** As request, after reading all of the request's own usage records. */
  readRequest(ref: string): Promise<WebRequest | undefined>;
  /** Whether readRequest has read this request's usage since data changed. */
  hasRead(ref: string): boolean;
  /** The requests and people as Capture's domain rules take them. */
  records(): { requests: Stored[]; people: Person[] };
}

export function captureSource(
  query: QueryData,
  behavior: string,
): CaptureSource {
  let requests = new Map<string, Stored>();
  let usage: UsageRecord[] = [];
  // Each request page's own usage, all of it, by request id.
  let ownUsage = new Map<string, UsageRecord[]>();
  let people: WebPerson[] = [];
  let persons: Person[] = [];
  let readAt = new Date(0).toISOString();
  let last: string | null = null;
  // Counts reads that changed something, so a request's usage read that one
  // overtook is dropped rather than kept over the newer data (#138).
  let generation = 0;

  function find(ref: string): Stored | undefined {
    const number = /^#?(\d+)$/.exec(ref)?.[1];
    return number === undefined
      ? requests.get(ref)
      : [...requests.values()].find((s) => s.number === Number(number));
  }

  return {
    async refresh() {
      const [requestRecords, personRecords, usageRecords] = await Promise
        .all([
          query(predicate(behavior, "request")),
          query(predicate(behavior, "person")),
          query(
            `${predicate(behavior, "usage")} && attributes.spentAt >= ${
              JSON.stringify(
                new Date(Date.now() - LIST_USAGE_DAYS * 86_400_000)
                  .toISOString(),
              )
            }`,
          ),
        ]);
      readAt = new Date().toISOString();
      const print = `${fingerprint(requestRecords)}|${
        fingerprint(personRecords)
      }|${fingerprint(usageRecords)}`;
      if (print === last) return false;
      last = print;
      generation++;
      ownUsage = new Map();
      const nextRequests = new Map<string, Stored>();
      for (const record of requestRecords) {
        const data = recordObject(record as never);
        // One a page can't read is left out, not the end of the page.
        if (data && typeof data.id === "string") {
          nextRequests.set(data.id, fromResource(data));
        }
      }
      requests = nextRequests;
      usage = readUsage(usageRecords);
      const personData = personRecords
        .map((r) => recordObject(r as never))
        .filter((d): d is Record<string, unknown> =>
          d !== null && typeof d.email === "string"
        );
      persons = personData.map(toPerson)
        .sort((a, b) => a.name.localeCompare(b.name));
      people = personData
        .map((d) => ({
          name: String(d.name),
          email: String(d.email),
          isBuilder: d.isBuilder === true,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
      return true;
    },

    overview() {
      const all = [...requests.values()];
      const summaries = all
        .map((stored) => toWebSummary(stored, all))
        .sort((a, b) =>
          b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id)
        );
      return {
        requests: summaries,
        people,
        usageDays: usageByDay(usage, new Date(), localDay),
        readAt,
      };
    },

    records() {
      return { requests: [...requests.values()], people: persons };
    },

    request(ref) {
      const stored = find(ref);
      return stored &&
        toWebRequest(
          stored,
          [...requests.values()],
          ownUsage.get(stored.request.id) ?? usage,
        );
    },

    async readRequest(ref) {
      const stored = find(ref);
      if (!stored) return undefined;
      const { id } = stored.request;
      const asOf = generation;
      const own = readUsage(
        await query(
          `${predicate(behavior, "usage")} && attributes.requestId == ${
            JSON.stringify(id)
          }`,
        ),
      );
      if (asOf !== generation) return this.request(ref);
      ownUsage.set(id, own);
      return toWebRequest(stored, [...requests.values()], own);
    },

    hasRead(ref) {
      const stored = find(ref);
      return stored === undefined || ownUsage.has(stored.request.id);
    },
  };
}
