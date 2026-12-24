import { assert, assertEquals, assertRejects } from "@std/assert";
import { FakeTime } from "@std/testing/time";
import { Ajv2020 } from "npm:ajv@8.17.1/dist/2020.js";
import addFormats from "npm:ajv-formats@3.0.1";
import { model } from "../extensions/models/capture.ts";
import { FakeSwamp } from "../extensions/models/_lib/capture/fake_swamp.ts";
import { goodSpec } from "../extensions/models/_lib/domain/test_fixtures.ts";

function setup() {
  // A different behavior name must work without reading a behavior named capture.
  const swamp = new FakeSwamp("team-requests");
  const context = swamp.context(model.globalArguments.parse({
    defaultAs: "olive@example.com",
    searchRegistry: false,
  }));
  async function run(
    method: keyof typeof model.methods,
    input: Record<string, unknown> = {},
  ) {
    const m = model.methods[method];
    const out = await m.execute(m.arguments.parse(input) as never, context);
    swamp.checkHandles(out.dataHandles);
    return out.dataHandles.map((h) => swamp.data(h.name)!);
  }
  return { run };
}

async function people(run: ReturnType<typeof setup>["run"]) {
  await run("add_person", { email: "olive@example.com", name: "Olive" });
  await run("add_person", {
    email: "bea@example.com",
    name: "Bea",
    builder: "true",
  });
}

async function contract(name: string) {
  const read = async (suffix: string) =>
    JSON.parse(
      await Deno.readTextFile(
        new URL(`../docs/contracts/${name}.${suffix}.json`, import.meta.url),
      ),
    );
  const ajv = new Ajv2020({ allErrors: true });
  addFormats.default(ajv);
  const validate = ajv.compile(await read("schema"));
  const example = await read("example");
  assert(validate(example), JSON.stringify(validate.errors));
  return (value: unknown) => {
    assert(validate(value), JSON.stringify(validate.errors));
    // A schema that accepts a document without its required core is useless.
    const broken = structuredClone(value) as Record<string, unknown>;
    if (name === "capture-request-v1") delete broken.agreedAt;
    else broken.items = [{ id: "missing-core" }];
    assertEquals(validate(broken), false);
  };
}

Deno.test("request read examples and method output share the v1 schemas", async () => {
  const checkRequest = await contract("capture-request-v1");
  const checkList = await contract("capture-request-list-v1");
  const time = new FakeTime("2026-12-17T09:00:00.000Z");
  try {
    const { run } = setup();
    await people(run);
    await run("create_request", { title: "Stock counts", description: "" });
    const [draft] = await run("get_request", { id: "1" });
    checkRequest(draft);
    assertEquals([draft.number, draft.agreedVersion, draft.agreedAt], [
      1,
      null,
      null,
    ]);
    await run("submit", { id: "1" });
    await run("join_request", { as: "bea@example.com", id: "1" });
    await run("edit_specification", {
      as: "bea@example.com",
      id: "1",
      specification: goodSpec,
    });
    await run("propose", { as: "bea@example.com", id: "1" });
    await run("agree", { id: "1", version: "1" });
    time.tick(1000);
    await run("revise_specification", {
      id: "1",
      reason: "Two stockrooms now",
      basedOnVersion: "1",
      specification: {
        ...goodSpec,
        desiredOutcome: "Counts for two stockrooms.",
      },
    });
    const [revising] = await run("get_request", { id: "1" });
    checkRequest(revising);
    assertEquals(revising.agreedVersion, 1);
    assertEquals(revising.agreedAt, "2026-12-17T09:00:00.000Z");
    await run("agree", { id: "1", version: "2" });
    time.tick(1000);
    await run("start_building", { as: "bea@example.com", id: "1" });
    const [building] = await run("get_request", { id: "#1" });
    checkRequest(building);
    assertEquals(building.status, "building");
    assertEquals(building.agreedVersion, 2);
    assertEquals(building.agreedAt, "2026-12-17T09:00:01.000Z");
    assertEquals(building.updatedAt, "2026-12-17T09:00:02.000Z");
    await run("create_request", { title: "Reminders", description: "" });
    const [list] = await run("list_requests");
    checkList(list);
    const items = list.items as Record<string, unknown>[];
    const summary = items.find((r) => r.number === 1)!;
    for (
      const key of [
        "id",
        "number",
        "title",
        "status",
        "updatedAt",
        "agreedVersion",
        "agreedAt",
      ]
    ) {
      assertEquals(summary[key], building[key]);
    }
    assertEquals(items.find((r) => r.number === 2)!.agreedVersion, null);
    assertEquals(items.find((r) => r.number === 2)!.agreedAt, null);
    assertEquals(list.changedSince, null);
  } finally {
    time.restore();
  }
});

Deno.test("get_request contract accepts Capture account identifiers", async () => {
  const check = await contract("capture-request-v1");
  const { run } = setup();
  const as = "reader@office-.example";
  await run("add_person", { email: as, name: "Reader" });
  await run("create_request", { as, title: "Stock counts", description: "" });
  const [output] = await run("get_request", { as, id: "1" });
  assertEquals(output.viewer, as);
  assertEquals(output.number, 1);
  check(output);
});

Deno.test("list_requests contract accepts Capture account identifiers", async () => {
  const check = await contract("capture-request-list-v1");
  const { run } = setup();
  const as = "reader@office-.example";
  await run("add_person", { email: as, name: "Reader" });
  await run("create_request", { as, title: "Stock counts", description: "" });
  const [output] = await run("list_requests", { as });
  assertEquals(output.viewer, as);
  assertEquals(
    (output.items as Record<string, unknown>[]).map((item) => item.number),
    [1],
  );
  check(output);
});

Deno.test("changedSince compares instants strictly before limiting and keeps read permissions", async () => {
  const time = new FakeTime("2026-12-17T09:00:00.000Z");
  try {
    const { run } = setup();
    await people(run);
    await run("create_request", { title: "Unchanged", description: "" });
    time.tick(1000);
    await run("create_request", { title: "At boundary", description: "" });
    const changedSince = "2026-12-17T10:00:01+01:00";
    time.tick(1000);
    await run("create_request", { title: "Changed", description: "" });
    time.tick(1000);
    await run("create_request", {
      as: "bea@example.com",
      title: "Private draft",
      description: "",
    });
    const [list] = await run("list_requests", { changedSince, max: "1" });
    assertEquals(
      (list.items as Record<string, unknown>[]).map((r) => r.title),
      ["Changed"],
    );
    assertEquals(list.truncated, false);
    assertEquals(list.changedSince, changedSince);
    // With no time filter, all three of Olive's requests still appear.
    const [all] = await run("list_requests");
    assertEquals((all.items as unknown[]).length, 3);
    await assertRejects(
      () => run("get_request", { id: "4" }),
      Error,
      "not_found",
    );
    const [empty] = await run("list_requests", {
      changedSince: "2026-12-17T09:00:02Z",
    });
    assertEquals(empty.items, []);
    await run("submit", { id: "3" });
    const [available] = await run("list_requests", {
      as: "bea@example.com",
      scope: "available",
      status: "discussing",
      changedSince: "2026-12-17T09:00:02Z",
    });
    assertEquals(
      (available.items as Record<string, unknown>[]).map((r) => r.number),
      [3],
    );
    await assertRejects(
      () =>
        run("list_requests", {
          scope: "available",
          changedSince,
        }),
      Error,
      "not_allowed",
    );
    const [limited] = await run("list_requests", { max: "1" });
    assertEquals(limited.truncated, true);
  } finally {
    time.restore();
  }
});

Deno.test("changedSince rejects invalid dates instead of silently returning no changes", () => {
  for (
    const changedSince of [
      "",
      "yesterday",
      "2026-12-17",
      "2026-02-30T09:00:00Z",
      "2026-12-17T09:00:00",
    ]
  ) {
    assertEquals(
      model.methods.list_requests.arguments.safeParse({ changedSince }).success,
      false,
    );
  }
});

Deno.test("scope=shared lists every request but drafts, with its people, for builders only", async () => {
  const check = await contract("capture-request-list-v1");
  const { run } = setup();
  await people(run);
  await run("create_request", { title: "Olive's draft", description: "" });
  await run("create_request", { title: "Olive's shared one", description: "" });
  await run("submit", { id: "2" });
  await run("create_request", {
    as: "bea@example.com",
    title: "Bea's draft",
    description: "",
  });
  // Bea is a builder but not on #2; shared still lists it, and no draft.
  const [shared] = await run("list_requests", {
    as: "bea@example.com",
    scope: "shared",
  });
  check(shared);
  assertEquals(shared.scope, "shared");
  const items = shared.items as Record<string, unknown>[];
  assertEquals(items.map((r) => r.number), [2]);
  assertEquals(items[0].yourRole, null);
  assertEquals(items[0].people, [{
    email: "olive@example.com",
    name: "Olive",
    roles: ["outcome_owner"],
  }]);
  // The other scopes don't carry people.
  const [mine] = await run("list_requests", {});
  assert(
    (mine.items as Record<string, unknown>[]).every((r) => !("people" in r)),
  );
  // Olive isn't a builder.
  await assertRejects(
    () => run("list_requests", { scope: "shared" }),
    Error,
    "not_allowed",
  );
});
