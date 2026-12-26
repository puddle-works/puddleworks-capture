import { describe, expect, it } from "./_lib/domain/test_bdd.ts";
import { FakeSwamp } from "./_lib/capture/fake_swamp.ts";
import {
  ListArgsSchema,
  MAX_LIST_CHARS,
  model,
  ReceiveArgsSchema,
} from "./capture_hub.ts";

// deno-lint-ignore no-explicit-any
type Loose = Record<string, any>;

/** The hub on the repo's FakeSwamp: data keyed by name, "latest" refused. */
function hub() {
  const swamp = new FakeSwamp("capture-hub", "@puddleworks/capture/hub");
  return Object.assign(swamp.context({}), { swamp });
}
type Hub = ReturnType<typeof hub>;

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
  yourRole: "outcome_owner",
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
  c: Hub,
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
  const out = await model.methods.receive.execute(a, c, now);
  c.swamp.checkHandles(out.dataHandles);
  return c.swamp.data("result-receive") as Loose;
}
async function listAll(c: Hub, args = {}) {
  await model.methods.list.execute(
    ListArgsSchema.parse({ by: "user:olive", ...args }),
    c,
  );
  return (c.swamp.data("result-list") as Loose).items as Loose[];
}

describe("@puddleworks/capture/hub", () => {
  it("declares its type at the version the manifest publishes", async () => {
    expect(model.type).toBe("@puddleworks/capture/hub");
    const manifest = await Deno.readTextFile(
      new URL("../../manifest.yaml", import.meta.url),
    );
    expect(model.version).toBe(
      manifest.match(/^version: "([^"]+)"$/m)?.[1],
    );
  });

  it("upgrades existing instances to its version, keeping their settings", () => {
    const last = model.upgrades.at(-1)!;
    expect(last.toVersion).toBe(model.version);
    expect(last.upgradeAttributes({})).toEqual({});
  });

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

  it("keeps machine and id pairs apart, however their names overlap (CAP-H1)", async () => {
    const c = hub();
    // "machine" + "a-r1" and "machine-a" + "r1" once shared one data name.
    await send(c, "user:machine-a", "machine-a", [
      item("r1", 1, "Victim's request", "2026-12-24T10:00:00Z"),
    ]);
    await send(c, "user:machine", "machine", [
      item("a-r1", 2, "Other request", "2026-12-24T10:00:00Z"),
      item("x/y", 3, "Slash", "2026-12-24T10:00:00Z"),
      item("x_y", 4, "Underscore", "2026-12-24T10:00:00Z"),
    ]);
    expect((await listAll(c)).map((r) => r.ref).sort()).toEqual([
      "machine #2",
      "machine #3",
      "machine #4",
      "machine-a #1",
    ]);
    // An empty full send from one machine marks only its own rows gone.
    const r = await send(c, "user:machine", "machine", [], { full: true });
    expect(r.counts.gone).toEqual(3);
    expect((await listAll(c)).map((x) => x.ref)).toEqual(["machine-a #1"]);
    // Every row has its own data name, and none is "latest".
    const rows = c.swamp.latest().filter((x) => x.specName === "row");
    expect(rows.length).toEqual(4);
    expect(rows.every((x) => /^row-[0-9a-f]{64}$/.test(x.name))).toBe(true);
  });

  it("takes only printable ASCII ids, so no two ids share a data name (CAP-L5)", () => {
    // TextEncoder turns each lone surrogate into U+FFFD: these two once
    // shared one row name, and only one was listed.
    const parse = (id: string) =>
      ReceiveArgsSchema.safeParse({
        by: "user:m",
        machine: "m",
        list: sent([
          item("ok-1", 1, "x", "2026-12-24T10:00:00Z"),
          item(id, 7, "y", "2026-12-24T10:00:00Z"),
        ]),
      });
    const rule =
      "An id must be 1 to 100 printable ASCII characters, with no spaces.";
    const hidden =
      "its id isn't shown, as it holds characters that aren't printable ASCII";
    // The refusal names the item, so its request can be found (review L3),
    // and never repeats a byte that isn't printable ASCII.
    const cases: [string, string][] = [
      ["a\uD800", hidden],
      ["a\uDC00", hidden],
      ["é", hidden],
      ["a\n", hidden],
      // DEL, just past "~", is a control character, not printable.
      ["a\x7f", hidden],
      ["\x7f", hidden],
      ["a b", 'its id is "a b"'],
      ["", 'its id is ""'],
      [
        "x".repeat(101),
        `its id starts "${"x".repeat(40)}" and is 101 characters long`,
      ],
    ];
    for (const [id, shown] of cases) {
      const parsed = parse(id);
      expect(parsed.success).toBe(false);
      const messages = parsed.error?.issues.map((i) => i.message);
      expect(messages).toEqual([
        `Item 2 in the list (request #7) can't be taken: ${shown}. ${rule}`,
      ]);
      expect(/^[\x20-\x7e]*$/.test(messages![0])).toBe(true);
    }
    for (const id of ["!", "~", "x".repeat(100)]) {
      expect(parse(id).success).toBe(true);
    }
  });

  it("takes only Capture's statuses, drops extra fields, and caps a list's size", async () => {
    const c = hub();
    for (const status of ["Draft", " draft", "made-up"]) {
      expect(
        ReceiveArgsSchema.safeParse({
          by: "user:m",
          machine: "m",
          list: sent([item("a", 1, "x", "2026-12-24T10:00:00Z", status)]),
        }).success,
      ).toBe(false);
    }
    await send(c, "user:m", "m", [{
      ...item("a", 1, "x", "2026-12-24T10:00:00Z"),
      secretExtra: "y".repeat(1000),
    }]);
    const [row] = await listAll(c);
    expect("secretExtra" in row).toBe(false);
    expect("yourRole" in row).toBe(false);
    const big = JSON.stringify(sent([{
      ...item("a", 1, "x", "2026-12-24T10:00:00Z"),
      pad: "z".repeat(MAX_LIST_CHARS),
    }]));
    expect(
      ReceiveArgsSchema.safeParse({ by: "user:m", machine: "m", list: big })
        .success,
    ).toBe(false);
  });
});
