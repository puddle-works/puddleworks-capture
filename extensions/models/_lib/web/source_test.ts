// The viewer's copy of Capture's data, read with swamp's data query.
import { describe, expect, it } from "../domain/test_bdd.ts";
import { agreedRequest, owner } from "../domain/test_fixtures.ts";
import { toResource } from "../capture/swamp_store.ts";
import { captureSource, predicate } from "./source.ts";

function records(version: number, extra: Record<string, unknown> = {}) {
  return {
    request: [{
      modelName: "capture",
      name: "request-r-1",
      version,
      attributes: {
        ...toResource({
          request: agreedRequest(),
          version,
          idempotencyKeys: [],
          before: null,
          legacy: null,
          number: 7,
        }),
        ...extra,
      },
    }],
    person: [{
      modelName: "capture",
      name: `person-${owner.userId}`,
      version: 1,
      content: JSON.stringify(owner),
    }],
  };
}

const DAY = 86_400_000;

/** A usage record for r-1 or r-2, spent `daysAgo` days ago. */
function usageRecord(requestId: string, ref: string, daysAgo: number) {
  return {
    modelName: "capture",
    name: `usage-${requestId}-${ref}`,
    version: 1,
    attributes: {
      requestId,
      source: "amp",
      ref,
      purpose: "",
      models: [{
        model: "sonnet",
        input: 100,
        output: 10,
        cacheRead: null,
        cacheWrite: null,
      }],
      startedAt: null,
      spentAt: new Date(Date.now() - daysAgo * DAY).toISOString(),
      recordedBy: owner.userId,
      recordedByName: owner.name,
      recordedAt: new Date().toISOString(),
    },
  };
}

/**
 * swamp's data query over these records. For usage it applies the
 * spentAt and requestId conditions it is given, as swamp does.
 */
function fakeQuery(
  current: () => ReturnType<typeof records>,
  usage: ReturnType<typeof usageRecord>[] = [],
) {
  const asked: string[] = [];
  const query = (p: string) => {
    asked.push(p);
    if (p.includes(`"usage"`)) {
      const since = /attributes\.spentAt >= "([^"]+)"/.exec(p)?.[1];
      const of = /attributes\.requestId == "([^"]+)"/.exec(p)?.[1];
      return Promise.resolve(
        usage.filter((u) =>
          (since === undefined || u.attributes.spentAt >= since) &&
          (of === undefined || u.attributes.requestId === of)
        ),
      );
    }
    return Promise.resolve(
      p.includes(`"request"`) ? current().request : current().person,
    );
  };
  return { asked, query };
}

describe("capture source", () => {
  it("asks for one behavior's requests and people", () => {
    expect(predicate("capture", "request")).toBe(
      `modelType == "@puddleworks/capture/requests" && modelName == "capture" && specName == "request"`,
    );
    expect(() => predicate(`x" || true || "`, "request")).toThrowError();
  });

  it("lists the requests newest first and the people by name", async () => {
    const { query } = fakeQuery(() => records(3));
    const source = captureSource(query, "capture");
    await source.refresh();
    const overview = source.overview();
    expect(overview.requests.map((r) => r.id)).toEqual(["r-1"]);
    expect(overview.people).toEqual([{
      name: owner.name,
      email: owner.email,
      isBuilder: false,
    }]);
    expect(source.request("r-1")?.title).toBe("Stock counts");
    expect(source.request("nope")).toBe(undefined);
  });

  it("finds a request by its number too, so /requests/7 opens it", async () => {
    const { query } = fakeQuery(() => records(3));
    const source = captureSource(query, "capture");
    await source.refresh();
    expect(source.overview().requests[0].number).toBe(7);
    expect(source.request("7")?.id).toBe("r-1");
    expect(source.request("#7")?.id).toBe("r-1");
    expect(source.request("8")).toBe(undefined);
  });

  it("reads a request saved before numbers as having none", async () => {
    const { query } = fakeQuery(() => {
      const r = records(3);
      delete (r.request[0].attributes as Record<string, unknown>).number;
      return r;
    });
    const source = captureSource(query, "capture");
    await source.refresh();
    expect(source.request("r-1")?.number).toBe(null);
  });

  it("says whether anything changed since the last read", async () => {
    let version = 3;
    const { query } = fakeQuery(() => records(version));
    const source = captureSource(query, "capture");
    expect(await source.refresh()).toBe(true);
    expect(await source.refresh()).toBe(false);
    version = 4;
    expect(await source.refresh()).toBe(true);
  });

  it("reads only the last 8 days' usage for the list, and all of a request's own for its page", async () => {
    const usage = [
      usageRecord("r-1", "today", 0),
      usageRecord("r-1", "last-month", 30),
      usageRecord("r-2", "yesterday", 1),
      usageRecord("r-2", "last-year", 365),
    ];
    const { asked, query } = fakeQuery(() => records(3), usage);
    const source = captureSource(query, "capture");
    await source.refresh();
    // The list's 7 days, plus one for time zones, and nothing older.
    const since = /attributes\.spentAt >= "([^"]+)"/.exec(
      asked.find((p) => p.includes(`"usage"`))!,
    )?.[1];
    expect(Math.round((Date.now() - Date.parse(since!)) / DAY)).toBe(8);
    const week = source.overview().usageDays;
    expect(week.reduce((n, d) => n + d.runs, 0)).toBe(2);

    // The page reads the request's own records, however old: an all-time total.
    asked.length = 0;
    const page = await source.readRequest("#7");
    expect(asked).toEqual([
      `${predicate("capture", "usage")} && attributes.requestId == "r-1"`,
    ]);
    expect(page?.usage.map((u) => u.ref)).toEqual(["today", "last-month"]);
    // Then the app's synchronous render shows the same.
    expect(source.request("r-1")?.usage.map((u) => u.ref)).toEqual([
      "today",
      "last-month",
    ]);
    expect(await source.readRequest("nope")).toBe(undefined);
  });

  // The 2026.12.12.1 review (#138): a refresh that lands while a page's own
  // usage is still being read makes that read stale, so it isn't kept.
  it("drops a request's usage read that a refresh overtook", async () => {
    const usage = [usageRecord("r-1", "old", 0)];
    let version = 3;
    const { query } = fakeQuery(() => records(version), usage);
    let release!: () => void;
    const held = new Promise<void>((resolve) => release = resolve);
    const slow = async (p: string) => {
      const answer = await query(p);
      if (p.includes("attributes.requestId")) await held;
      return answer;
    };
    const source = captureSource(slow, "capture");
    await source.refresh();
    const reading = source.readRequest("r-1");
    // While it reads, a new usage record lands and the poll sees it.
    usage.push(usageRecord("r-1", "new", 0));
    version = 4;
    expect(await source.refresh()).toBe(true);
    release();
    await reading;
    expect(source.hasRead("r-1")).toBe(false);
    expect(source.request("r-1")?.usage.map((u) => u.ref).sort()).toEqual([
      "new",
      "old",
    ]);
    // The next read keeps what it reads.
    await source.readRequest("r-1");
    expect(source.hasRead("r-1")).toBe(true);
  });

  it("skips a record it can't read rather than failing the page", async () => {
    const { query } = fakeQuery(() =>
      ({
        ...records(1),
        request: [{
          modelName: "capture",
          name: "x",
          version: 1,
          content: "{",
        }],
      }) as never
    );
    const source = captureSource(query, "capture");
    await source.refresh();
    expect(source.overview().requests).toEqual([]);
  });
});
