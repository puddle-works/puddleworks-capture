import { describe, expect, it } from "./_lib/domain/test_bdd.ts";
import {
  type HubContext,
  ListArgsSchema,
  model,
  ReceiveArgsSchema,
} from "./capture_hub.ts";

// deno-lint-ignore no-explicit-any
type Loose = Record<string, any>;

/** swamp's data as the hub sees it: every version written, read back in order. */
function hub(): HubContext & { results: Record<string, unknown>[] } {
  const saved: { spec: string; data: Record<string, unknown> }[] = [];
  const results: Record<string, unknown>[] = [];
  return {
    definition: { name: "reservoir" },
    readModelData: (_m, spec) =>
      Promise.resolve(
        saved.filter((s) => s.spec === spec).map((s) => ({
          attributes: structuredClone(s.data),
        })),
      ),
    writeResource: (spec, name, data) => {
      saved.push({ spec, data: structuredClone(data) });
      if (spec === "result") results.push(data);
      return Promise.resolve({ name });
    },
    results,
  };
}

const item = (
  id: string,
  number: number,
  title: string,
  updatedAt: string,
  status = "agreed",
) => ({
  id,
  number,
  title,
  status,
  updatedAt,
  agreedVersion: status === "agreed" ? 2 : null,
  agreedAt: status === "agreed" ? "2026-12-20T10:00:00Z" : null,
  yourRole: "requester",
});
const sent = (items: unknown[], truncated = false) => ({
  format: "puddleworks.dev/capture-request-list/v1",
  viewer: "sender@example.com",
  scope: "shared",
  status: null,
  changedSince: null,
  items,
  truncated,
  fetchedAt: "2026-12-24T12:00:00Z",
});

async function send(
  c: ReturnType<typeof hub>,
  by: string,
  machine: string,
  items: unknown[],
  extra: Record<string, unknown> = {},
  now = new Date("2026-12-24T12:00:00Z"),
) {
  const a = ReceiveArgsSchema.parse({
    by,
    machine,
    list: JSON.stringify(sent(items)),
    ...extra,
  });
  await model.methods.receive.execute(a, c, now);
  return c.results.at(-1) as Loose;
}
async function listAll(c: ReturnType<typeof hub>, args = {}) {
  await model.methods.list.execute(
    ListArgsSchema.parse({ by: "user:olive", ...args }),
    c,
  );
  return (c.results.at(-1) as Loose).items as Loose[];
}

describe("@puddleworks/capture/hub", () => {
  it("receive keeps the latest copy of each request, from the login's own machine", async () => {
    const c = hub();
    const r1 = await send(c, "user:mac-desk", "mac-desk", [
      item("a", 12, "Archive old threads", "2026-12-24T10:00:00Z"),
      item("b", 13, "Weekly digest", "2026-12-24T11:00:00Z"),
    ]);
    expect(r1.counts).toEqual({ saved: 2, unchanged: 0, refused: 0, gone: 0 });
    expect(r1.acknowledged).toEqual("2026-12-24T11:00:00Z");
    // The same send again changes nothing; an older copy doesn't overwrite.
    const r2 = await send(c, "user:mac-desk", "mac-desk", [
      item("a", 12, "Archive old threads", "2026-12-24T10:00:00Z"),
      item("b", 13, "Weekly digest (old)", "2026-12-24T09:00:00Z"),
    ]);
    expect(r2.counts).toEqual({ saved: 0, unchanged: 2, refused: 0, gone: 0 });
    const r3 = await send(c, "user:mac-desk", "mac-desk", [
      item("a", 12, "Archive old threads", "2026-12-24T12:30:00Z", "building"),
    ]);
    expect(r3.counts.saved).toEqual(1);
    expect(r3.acknowledged).toEqual("2026-12-24T12:30:00Z");
    const rows = await listAll(c);
    expect(rows.map((r) => [r.ref, r.status, r.title])).toEqual([
      ["mac-desk #12", "building", "Archive old threads"],
      ["mac-desk #13", "agreed", "Weekly digest"],
    ]);
  });

  it("receive refuses another machine's list, and drafts", async () => {
    const c = hub();
    await expect.rejects(
      send(c, "user:studio", "mac-desk", [
        item("a", 1, "x", "2026-12-24T10:00:00Z"),
      ]),
      expect.objectContaining({
        message: expect.stringContaining("can send only machine studio's list"),
      }),
    );
    const r = await send(c, "user:studio", "studio", [
      item("d", 4, "Half an idea", "2026-12-24T10:00:00Z", "draft"),
      item("e", 5, "Real one", "2026-12-24T10:00:00Z"),
      item("e", 5, "Real one", "2026-12-24T10:00:00Z"),
    ]);
    expect(r.counts).toEqual({ saved: 1, unchanged: 0, refused: 2, gone: 0 });
    expect(r.refused.map((x: { why: string }) => x.why)).toEqual([
      "drafts stay on their machine",
      "sent twice in one list",
    ]);
    expect((await listAll(c)).map((x) => x.ref)).toEqual(["studio #5"]);
  });

  it("a full send marks what it left out as gone, and refuses a cut-short list", async () => {
    const c = hub();
    await send(c, "user:mac-desk", "mac-desk", [
      item("a", 1, "One", "2026-12-24T10:00:00Z"),
      item("b", 2, "Two", "2026-12-24T10:00:00Z"),
    ]);
    await send(c, "user:studio", "studio", [
      item("z", 9, "Studio's", "2026-12-24T10:00:00Z"),
    ]);
    const r = await send(c, "user:mac-desk", "mac-desk", [
      item("a", 1, "One", "2026-12-24T10:00:00Z"),
    ], { full: "true" });
    expect(r.counts).toEqual({ saved: 0, unchanged: 1, refused: 0, gone: 1 });
    // Another machine's rows are never touched by mac-desk's full send.
    expect((await listAll(c)).map((x) => x.ref).sort()).toEqual([
      "mac-desk #1",
      "studio #9",
    ]);
    // It comes back when it is sent again.
    await send(c, "user:mac-desk", "mac-desk", [
      item("b", 2, "Two", "2026-12-24T10:00:00Z"),
    ]);
    expect((await listAll(c, { machine: "mac-desk" })).length).toEqual(2);
    const a = ReceiveArgsSchema.parse({
      by: "user:mac-desk",
      machine: "mac-desk",
      list: sent([], true),
      full: true,
    });
    await expect.rejects(
      model.methods.receive.execute(a, c),
      expect.objectContaining({
        message: expect.stringContaining("cut short"),
      }),
    );
  });

  it("list shows a moved request's old copy pointing at its new machine, and likely repeats", async () => {
    const c = hub();
    await send(c, "user:mac-desk", "mac-desk", [
      item(
        "m",
        7,
        "Nightly backup of the Capture record",
        "2026-12-24T09:00:00Z",
      ),
      item("q", 8, "Slack thread for each request", "2026-12-24T09:00:00Z"),
    ]);
    // Moved with export_snapshot and import: same id, newer, on studio.
    await send(c, "user:studio", "studio", [
      item(
        "m",
        3,
        "Nightly backup of the Capture record",
        "2026-12-24T11:00:00Z",
      ),
      item(
        "s",
        4,
        "Backup the Capture record every night",
        "2026-12-24T10:00:00Z",
      ),
    ]);
    const rows = await listAll(c);
    const byRef = Object.fromEntries(rows.map((r) => [r.ref, r]));
    expect(byRef["mac-desk #7"].movedTo).toEqual("studio #3");
    expect(byRef["studio #3"].movedTo).toEqual(null);
    expect(byRef["studio #4"].likelyRepeats).toEqual(["mac-desk #7"]);
    expect(byRef["mac-desk #8"].likelyRepeats).toEqual([]);
    // Filters.
    expect((await listAll(c, { status: "AGREED", max: 1 })).length).toEqual(1);
  });

  it("receive keeps a request's people from an earlier send when a later one has none", async () => {
    const c = hub();
    await send(c, "user:mac-desk", "mac-desk", [{
      ...item("a", 1, "One", "2026-12-24T10:00:00Z"),
      people: [{ email: "olive@example.com", roles: ["requester"] }],
    }]);
    await send(c, "user:mac-desk", "mac-desk", [
      item("a", 1, "One", "2026-12-24T11:00:00Z", "building"),
    ]);
    const [row] = await listAll(c);
    expect(row.people).toEqual([{
      email: "olive@example.com",
      roles: ["requester"],
    }]);
    expect(row.status).toEqual("building");
  });
});
