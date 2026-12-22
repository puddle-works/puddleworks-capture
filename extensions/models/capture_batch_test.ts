// run_batch and batch_latest end to end against a fake swamp (request #103):
// a file of actions run in one method run, what it records, and the two
// answers read from that record.
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { describe, it } from "@std/testing/bdd";
import { goodSpec } from "./_lib/domain/test_fixtures.ts";
import { FakeSwamp } from "./_lib/capture/fake_swamp.ts";
import { model } from "./capture.ts";

const OLIVE = "olive@example.com"; // owns requests, not a builder
const BEA = "bea@example.com"; // a builder
type Json = Record<string, unknown>;
type MethodName = keyof typeof model.methods;

/** A Capture with two people and `drafts` drafts of Olive's, in its own folder. */
async function capture(drafts = 1) {
  const dir = await Deno.makeTempDir();
  const swamp = new FakeSwamp();
  const context = swamp.context(
    model.globalArguments.parse({ searchRegistry: false }),
    dir,
  );
  async function run(method: MethodName, input: Json = {}) {
    const m = model.methods[method];
    // deno-lint-ignore no-explicit-any
    const out = await (m.execute as any)(m.arguments.parse(input), context);
    swamp.checkHandles(out.dataHandles);
    return out;
  }
  await run("add_person", { email: OLIVE, name: "Olive Owner" });
  await run("add_person", { email: BEA, name: "Bea Builder", builder: true });
  for (let n = 1; n <= drafts; n++) {
    await run("create_request", {
      as: OLIVE,
      title: `Need ${n}`,
      description: "",
    });
  }
  const file = async (name: string, content: unknown) => {
    await Deno.writeTextFile(
      `${dir}/${name}`,
      typeof content === "string" ? content : JSON.stringify(content),
    );
    return name;
  };
  // deno-lint-ignore no-explicit-any
  const request = (n: number): any =>
    swamp.latest().find((r) =>
      r.specName === "request" && r.attributes.number === n
    )!.attributes;
  // deno-lint-ignore no-explicit-any
  const record = (): any => swamp.data("batch-latest");
  const batch = async (actions: unknown[], as = OLIVE) => {
    await run("run_batch", { as, batch: await file("b.json", { actions }) });
    return record();
  };
  const etag = async (n: number, as = OLIVE) => {
    await run("get_request", { as, id: String(n) });
    return swamp.data(`view-${request(n).id}`)!.etag as string;
  };
  const answer = async (show: "run" | "failures") => {
    await run("batch_latest", { show });
    const found = swamp.data(`batch-answer-${show}`)!;
    return (found.items as { text: string }[]).map((i) => i.text);
  };
  return {
    dir,
    swamp,
    context,
    run,
    file,
    request,
    record,
    batch,
    etag,
    answer,
  };
}

const refusal = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise;
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error("Expected it to be refused.");
};
const outcomes = (record: { actions: Json[] }) =>
  record.actions.map((a) => a.outcome);
/** What a run may change: everything but Capture's own requests and people. */
const kept = (swamp: FakeSwamp) =>
  JSON.stringify(
    swamp.written.filter((r) =>
      r.specName === "request" || r.specName === "person"
    ),
  );
const { recipe: _recipe, ...noRecipe } = goodSpec;
const appSpec = { ...noRecipe, kind: "app" };
const newer = { ...appSpec, problemStatement: "A newer problem." };

describe("run_batch", () => {
  it("runs a file of actions in order and records each request's states (AC4)", async () => {
    const c = await capture(3);
    await c.file("spec.json", appSpec);
    const r = await c.batch([
      { request: 1, action: "edit_details", title: "Better title" },
      {
        request: "#1",
        action: "edit_specification",
        specification: "spec.json",
      },
      { request: "1", action: "submit" },
      { request: c.request(1).id, action: "propose" },
      { request: 2, action: "withdraw", reason: "Done by hand." },
      { request: 3, action: "close_as_duplicate", of: 1 },
    ]);
    assertEquals(outcomes(r), Array(6).fill("done"));
    assertEquals(r.counts, { done: 6, skipped: 0, failed: 0, notRun: 0 });
    assertEquals(
      r.requests.map((
        { number, title, before, expected, actual }: Json,
      ) => [number, title, before, expected, actual]),
      [
        [
          1,
          "Better title",
          "draft",
          "ready_for_agreement",
          "ready_for_agreement",
        ],
        [2, "Need 2", "draft", "withdrawn", "withdrawn"],
        [3, "Need 3", "draft", "duplicate", "duplicate"],
      ],
    );
    assertEquals(
      c.request(1).specifications[0].content.problemStatement,
      appSpec.problemStatement,
    );
    assertEquals(c.request(2).closedReason, "Done by hand.");
    assertEquals(r.batch, "b.json");
    assertEquals(r.ranAs, OLIVE);
    assert(r.finishedAt >= r.startedAt);
    assertEquals(r.stopped, null);
  });

  it("joins, and asks for changes, as a builder", async () => {
    const c = await capture(1);
    await c.file("spec.json", appSpec);
    await c.batch([
      { request: 1, action: "edit_specification", specification: "spec.json" },
      { request: 1, action: "submit" },
      { request: 1, action: "propose" },
    ]);
    const r = await c.batch([
      { request: 1, action: "join_request" },
      { request: 1, action: "request_changes", note: "Say which phone." },
    ], BEA);
    assertEquals(outcomes(r), ["done", "done"]);
    assertEquals(c.request(1).participants[1].email, BEA);
    assertEquals(r.requests[0].expected, "discussing");
    assertEquals(r.requests[0].actual, "discussing");
  });

  it("revises an agreed spec from an outcome spec and from a plain spec", async () => {
    const c = await capture(2);
    await c.file("spec.json", appSpec);
    for (const id of ["1", "2"]) {
      await c.run("edit_specification", {
        as: OLIVE,
        id,
        specification: appSpec,
      });
      await c.run("submit", { as: OLIVE, id });
      await c.run("propose", { as: OLIVE, id });
      await c.run("agree", { as: OLIVE, id, version: 1 });
    }
    const doc = c.swamp.data(`outcome-spec-${c.request(1).id}`)! as Json;
    await c.file("outcome.json", {
      ...doc,
      specification: {
        ...doc.specification as Json,
        problemStatement: newer.problemStatement,
      },
    });
    await c.file("newer.json", newer);
    const r = await c.batch([
      {
        request: 1,
        action: "revise_specification",
        outcomeSpec: "outcome.json",
        reason: "It grew.",
      },
      {
        request: 2,
        action: "revise_specification",
        specification: "newer.json",
        basedOnVersion: 1,
        reason: "It grew.",
      },
    ]);
    assertEquals(outcomes(r), ["done", "done"]);
    for (const n of [1, 2]) {
      const last = c.request(n).specifications.at(-1);
      assertEquals([last.version, last.status, last.content.problemStatement], [
        2,
        "proposed",
        newer.problemStatement,
      ]);
      assertEquals(r.requests[n - 1].expected, "ready_for_agreement");
      assertEquals(r.requests[n - 1].actual, "ready_for_agreement");
    }
  });

  it("never proposes the old spec when a spec action wasn't done", async () => {
    const c = await capture(1);
    await c.run("edit_specification", {
      as: OLIVE,
      id: "1",
      specification: appSpec,
    });
    await c.file("newer.json", newer);
    const r = await c.batch([
      {
        request: 1,
        action: "revise_specification",
        specification: "newer.json",
        basedOnVersion: 1,
        reason: "x",
      },
      { request: 1, action: "submit" },
      { request: 1, action: "propose" },
    ]);
    assertEquals(outcomes(r), ["skipped", "skipped", "skipped"]);
    assertEquals(c.request(1).status, "draft");
    assertEquals(r.requests[0].expected, "ready_for_agreement");
    assertEquals(r.requests[0].actual, "draft");
  });

  it("skips what doesn't fit the state, goes on, and can be run again", async () => {
    const c = await capture(2);
    await c.file("spec.json", appSpec);
    const lone = await c.batch([{ request: 2, action: "propose" }]);
    assertEquals(outcomes(lone), ["skipped"]);
    assertStringIncludes(lone.actions[0].reason, "Can't propose");
    // The proposal never happened, so the request isn't as expected.
    assertEquals([lone.requests[0].expected, lone.requests[0].actual], [
      "ready_for_agreement",
      "draft",
    ]);

    const actions = [
      { request: 1, action: "submit" },
      { request: 1, action: "edit_specification", specification: "spec.json" },
      { request: 1, action: "propose" },
      { request: 2, action: "submit" },
    ];
    assertEquals(outcomes(await c.batch(actions)), Array(4).fill("done"));
    const before = kept(c.swamp);
    const again = await c.batch(actions);
    assertEquals(outcomes(again), Array(4).fill("skipped"));
    assertEquals(kept(c.swamp), before);
    assert(again.requests.every((r: Json) => r.expected === r.actual));
  });

  it("skips an action whose etag no longer matches, and changes nothing (AC2)", async () => {
    const c = await capture(2);
    const old = await c.etag(1);
    const other = await c.etag(2);
    await c.run("edit_details", { as: OLIVE, id: "1", title: "Changed since" });
    const now = await c.etag(1);
    assert(now !== old);
    const before = JSON.stringify(c.request(1));
    const r = await c.batch([
      { request: 1, action: "submit", etag: old },
      { request: 1, action: "withdraw" },
      { request: 2, action: "submit", etag: other },
    ]);
    assertEquals(outcomes(r), ["skipped", "skipped", "done"]);
    assertEquals(JSON.stringify(c.request(1)), before);
    assertStringIncludes(r.actions[0].reason, old);
    assertStringIncludes(r.actions[0].reason, now);
  });

  it("takes one etag for several actions on a request", async () => {
    const c = await capture(1);
    await c.file("spec.json", appSpec);
    const etag = await c.etag(1);
    const r = await c.batch([
      {
        request: 1,
        action: "edit_specification",
        specification: "spec.json",
        etag,
      },
      { request: 1, action: "submit", etag },
      { request: 1, action: "propose", etag },
    ]);
    assertEquals(outcomes(r), ["done", "done", "done"]);
  });

  it("gives an etag that every kind of change raises, on both reads", async () => {
    const c = await capture(1);
    await c.run("submit", { as: OLIVE, id: "1" });
    const seen = [await c.etag(1)];
    const step = async (method: MethodName, input: Json) => {
      await c.run(method, { id: "1", ...input });
      seen.push(await c.etag(1));
    };
    await step("join_request", { as: BEA });
    await step("post_message", { as: BEA, kind: "comment", body: "Hello" });
    await step("edit_specification", { as: BEA, specification: appSpec });
    await step("propose", { as: BEA });
    assertEquals(new Set(seen).size, seen.length);
    await c.run("list_requests", { as: OLIVE });
    const list = c.swamp.data("requests-mine-all")!.items as Json[];
    assertEquals(list[0].etag, seen.at(-1));
  });

  it("goes on with other requests after a refusal, not with the same one", async () => {
    const c = await capture(2);
    await c.run("submit", { as: OLIVE, id: "1" });
    await c.run("join_request", { as: BEA, id: "1" });
    await c.run("submit", { as: OLIVE, id: "2" });
    const r = await c.batch([
      { request: 1, action: "withdraw" },
      {
        request: 1,
        action: "edit_specification",
        specification: await c.file("spec.json", appSpec),
      },
      { request: 2, action: "join_request" },
    ], BEA);
    assertEquals(outcomes(r), ["failed", "skipped", "done"]);
    assertEquals(
      r.actions[0].reason,
      "As a builder you can't withdraw the request.",
    );
  });

  it("refuses with the words the single method uses", async () => {
    const c = await capture(2);
    const spec = await c.file("spec.json", appSpec);
    const doc = { ...appSpec };
    const cases: [Json, MethodName, Json][] = [
      [{ action: "propose" }, "propose", {}],
      [{ action: "request_changes" }, "request_changes", {}],
      [{ action: "join_request" }, "join_request", {}],
      [{ action: "close_as_duplicate", of: 1 }, "close_as_duplicate", {
        of: "1",
      }],
      [
        {
          action: "revise_specification",
          specification: spec,
          basedOnVersion: 9,
          reason: "x",
        },
        "revise_specification",
        { specification: doc, basedOnVersion: 9, reason: "x" },
      ],
    ];
    for (const [action, method, input] of cases) {
      const single = await refusal(
        c.run(method, { as: OLIVE, id: "1", ...input }),
      );
      const r = await c.batch([{ request: 1, ...action }]);
      assertEquals(
        single.replace(/ \(\w+\)$/, ""),
        r.actions[0].reason,
        method,
      );
    }
    await c.run("withdraw", { as: OLIVE, id: "2" });
    for (
      const [action, input] of [
        [{ action: "submit" }, {}],
        [{ action: "withdraw" }, {}],
        [{ action: "edit_details", title: "No" }, { title: "No" }],
        [{ action: "edit_specification", specification: spec }, {
          specification: doc,
        }],
      ] as [Json, Json][]
    ) {
      const single = await refusal(
        c.run(action.action as MethodName, { as: OLIVE, id: "2", ...input }),
      );
      const r = await c.batch([{ request: 2, ...action }]);
      assertEquals(outcomes(r), ["skipped"]);
      assertEquals(single.replace(/ \(\w+\)$/, ""), r.actions[0].reason);
    }
  });

  it("lands in the state each action is said to lead to", async () => {
    const c = await capture(1);
    const spec = await c.file("spec.json", appSpec);
    const one = async (action: Json, as = OLIVE) => {
      const r = await c.batch([{ request: 1, ...action }], as);
      assertEquals(outcomes(r), ["done"], JSON.stringify(r.actions));
      assertEquals(
        r.requests[0].expected,
        r.requests[0].actual,
        String(action.action),
      );
      return r.requests[0].actual;
    };
    assertEquals(
      await one({ action: "edit_specification", specification: spec }),
      "draft",
    );
    assertEquals(
      await one({ action: "edit_details", currentProcess: "By hand" }),
      "draft",
    );
    assertEquals(await one({ action: "submit" }), "discussing");
    assertEquals(await one({ action: "join_request" }, BEA), "discussing");
    assertEquals(await one({ action: "propose" }), "ready_for_agreement");
    assertEquals(await one({ action: "request_changes" }), "discussing");
    assertEquals(
      await one({
        action: "revise_specification",
        specification: spec,
        basedOnVersion: 1,
        reason: "x",
      }),
      "ready_for_agreement",
    );
    assertEquals(await one({ action: "withdraw" }), "withdrawn");
  });

  it("lets a builder close a draft they can't read, recorded like any other", async () => {
    const c = await capture(2);
    await c.run("submit", { as: OLIVE, id: "1" });
    const stale = await c.batch(
      [{ request: 2, action: "close_as_duplicate", of: 1, etag: "r99" }],
      BEA,
    );
    assertEquals(outcomes(stale), ["skipped"]);
    assert(!/r1\b/.test(stale.actions[0].reason), stale.actions[0].reason);
    assertEquals(stale.requests[0].title, null);
    const r = await c.batch([{
      request: 2,
      action: "close_as_duplicate",
      of: 1,
    }], BEA);
    assertEquals(outcomes(r), ["done"]);
    assertEquals(
      [r.requests[0].title, r.requests[0].expected, r.requests[0].actual],
      ["Need 2", "duplicate", "duplicate"],
    );
  });

  it("never tells an unreadable draft from a request that isn't there", async () => {
    const c = await capture(1);
    const etag = await c.etag(1);
    const tried = async (action: Json) => {
      const r = await c.batch([action], BEA);
      const text = JSON.stringify(
        [
          r.actions,
          r.requests,
          await c.answer("run"),
          await c.answer("failures"),
        ],
      );
      return text.replaceAll(/#(99|1)\b|"request":"(99|1)"/g, "REF")
        .replaceAll(/\d+ \w+ \d{4}, \d\d:\d\d UTC/g, "WHEN");
    };
    for (const action of ["submit", "join_request", "withdraw"]) {
      const missing = await tried({ request: 99, action });
      assertEquals(await tried({ request: 1, action }), missing);
      assertEquals(await tried({ request: 1, action, etag }), missing);
      assertEquals(await tried({ request: 1, action, etag: "r77" }), missing);
      assertStringIncludes(
        missing,
        "There is no such request, or it isn't shared with you.",
      );
      assertStringIncludes(missing, '"failed"');
      assert(!missing.includes("Need 1"));
      assert(!missing.includes("draft"));
    }
    // The same draft by number and by id isn't shown to be one request.
    const both = await c.batch([
      { request: 1, action: "submit" },
      { request: c.request(1).id, action: "submit" },
    ], BEA);
    assertEquals(both.requests.length, 2);
    assertEquals(outcomes(both), ["failed", "failed"]);
  });

  it("keeps a hidden draft's title and state out of the first save and the last", async () => {
    const c = await capture(2);
    await c.run("submit", { as: OLIVE, id: "1" });
    await c.batch([
      { request: 1, action: "join_request" },
      { request: 2, action: "submit" },
    ], BEA);
    const saves = c.swamp.written.filter((r) => r.name === "batch-latest");
    assert(saves.length >= 2, `${saves.length} saves`);
    assertEquals(saves[0].attributes.finishedAt, null);
    assertEquals(outcomes(saves[0].attributes as never), [
      "not_run",
      "not_run",
    ]);
    for (const s of saves) {
      const text = JSON.stringify(s.attributes);
      assert(!text.includes("Need 2"), text);
      assert(!text.includes(c.request(2).id), text);
      assert(!text.includes('"draft"'), text);
    }
  });

  it("stops on an error that isn't a refusal, keeping a record of it", async () => {
    const c = await capture(3);
    const write = c.context.writeResource;
    const broken = c.request(2).id;
    c.context.writeResource = (spec, name, data) =>
      name === `request-${broken}`
        ? Promise.reject(new Error("disk full"))
        : write(spec, name, data);
    const batch = await c.file("b.json", {
      actions: [1, 2, 3].map((request) => ({ request, action: "submit" })),
    });
    assertStringIncludes(
      await refusal(c.run("run_batch", { as: OLIVE, batch })),
      "disk full",
    );
    const r = c.record();
    assertEquals(outcomes(r), ["done", "failed", "not_run"]);
    assertStringIncludes(r.stopped, "disk full");
    assertEquals(r.requests.map((q: Json) => q.actual), [
      "discussing",
      "draft",
      "draft",
    ]);
    assertStringIncludes((await c.answer("run")).join("\n"), "disk full");
  });

  it("refuses a stand-in, someone unknown, and a run that names nobody", async () => {
    const c = await capture(1);
    await c.run("add_person", {
      email: "bot@example.com",
      name: "Bot",
      standIn: "builder",
    });
    const batch = await c.file("b.json", {
      actions: [{ request: 1, action: "submit" }],
    });
    const before = c.swamp.written.length;
    assertStringIncludes(
      await refusal(c.run("run_batch", { as: "bot@example.com", batch })),
      "stand-in",
    );
    assertStringIncludes(
      await refusal(c.run("run_batch", { as: "who@example.com", batch })),
      "people list",
    );
    assert(!model.methods.run_batch.arguments.safeParse({ batch }).success);
    assertEquals(c.swamp.written.length, before);
  });

  it("checks the whole file and every spec file first, changing nothing", async () => {
    const c = await capture(1);
    await c.batch([{ request: 1, action: "propose" }]);
    const good = { request: 1, action: "submit" };
    await c.file("bad.json", { problemStatement: 7 });
    await c.file("broken.json", "{ not json");
    const cases: [unknown, string][] = [
      ["{ not json", "isn't valid JSON"],
      [{ actions: [] }, "actions"],
      [{ actions: Array(501).fill(good) }, "500"],
      [{ actions: [good], extra: 1 }, "extra"],
      [{ actions: [good, { request: 1, action: "agree" }] }, "Action 2"],
      [
        { actions: [good, { request: 1, action: "submit", note: "x" }] },
        "note",
      ],
      [{ actions: [good, { action: "submit" }] }, "request"],
      [{ actions: [good, { request: 1, action: "edit_details" }] }, "title"],
      [{ actions: [good, { request: 1, action: "close_as_duplicate" }] }, "of"],
      [{
        actions: [good, {
          request: 1,
          action: "edit_specification",
          specification: "none.json",
        }],
      }, "none.json"],
      [{
        actions: [good, {
          request: 1,
          action: "edit_specification",
          specification: "bad.json",
        }],
      }, "problemStatement"],
      [{
        actions: [good, {
          request: 1,
          action: "edit_specification",
          specification: "broken.json",
        }],
      }, "isn't valid JSON"],
      [{
        actions: [good, {
          request: 1,
          action: "edit_specification",
          specification: "https://example.com/s.json",
        }],
      }, "URL"],
      [{
        actions: [good, {
          request: 1,
          action: "revise_specification",
          specification: "bad.json",
          reason: "x",
        }],
      }, "basedOnVersion"],
      [{
        actions: [good, {
          request: 1,
          action: "revise_specification",
          reason: "x",
        }],
      }, "outcomeSpec"],
      [{
        actions: [good, {
          request: 1,
          action: "revise_specification",
          outcomeSpec: "bad.json",
          reason: "x",
        }],
      }, "outcome-spec"],
      [{
        actions: [good, {
          request: 1,
          action: "revise_specification",
          outcomeSpec: "bad.json",
        }],
      }, "reason"],
    ];
    const before = c.swamp.written.length;
    for (const [content, says] of cases) {
      const batch = await c.file("b.json", content);
      const message = await refusal(c.run("run_batch", { as: OLIVE, batch }));
      assertStringIncludes(message, says);
      assertStringIncludes(message, "nothing was changed");
    }
    assertStringIncludes(
      await refusal(c.run("run_batch", { as: OLIVE, batch: "missing.json" })),
      "missing.json",
    );
    assertEquals(c.swamp.written.length, before);
    // Every problem at once, so a file is put right in one go.
    const batch = await c.file("b.json", {
      actions: [{ request: 1, action: "agree" }, {
        request: 1,
        action: "edit_specification",
        specification: "none.json",
      }],
    });
    const all = await refusal(c.run("run_batch", { as: OLIVE, batch }));
    assertStringIncludes(all, "Action 1");
    assertStringIncludes(all, "Action 2");
  });

  it("reads spec files beside the batch file, wherever that is", async () => {
    const c = await capture(1);
    await Deno.mkdir(`${c.dir}/sub`);
    await c.file("sub/spec.json", appSpec);
    await c.file("sub/b.json", {
      actions: [{
        request: 1,
        action: "edit_specification",
        specification: "spec.json",
      }],
    });
    await c.run("run_batch", { as: OLIVE, batch: `${c.dir}/sub/b.json` });
    assertEquals(outcomes(c.record()), ["done"]);
    assertEquals(c.record().batch, "b.json");
  });
});

describe("batch_latest", () => {
  it("has no lines when no run was stored, so the empty answer shows (AC5)", async () => {
    const c = await capture(1);
    assertEquals(await c.answer("run"), []);
    assertEquals(await c.answer("failures"), []);
  });

  it("answers from a mixed run and touches no request (AC1, AC6)", async () => {
    const c = await capture(3);
    await c.batch([
      { request: 1, action: "submit" },
      { request: 2, action: "propose" },
      { request: 99, action: "submit" },
    ]);
    const before = kept(c.swamp);
    const run = await c.answer("run");
    assert(
      /^Last capture triage run: \d+ \w+ \d{4}, \d\d:\d\d UTC, from b\.json: 1 done, 1 skipped, 1 failed\.$/
        .test(run[0]),
      run[0],
    );
    assertEquals(run.slice(1), [
      "Not in the expected state:",
      "#2 Need 2: expected ready for agreement, is draft",
      "#99: expected discussing, but it is not readable or not found",
    ]);
    const failures = await c.answer("failures");
    assertEquals(failures.length, 3);
    assertStringIncludes(
      failures[1],
      "#2 Need 2: propose skipped. Can't propose",
    );
    assertStringIncludes(failures[1], "It was draft when the run ended.");
    assertStringIncludes(
      failures[2],
      "#99: submit failed. There is no such request, or it isn't shared with you.",
    );
    assertEquals(kept(c.swamp), before);
    // It reads without waiting for a run to end.
    assertEquals(model.methods.batch_latest.kind, "read");
  });

  it("says so when all went well", async () => {
    const c = await capture(1);
    await c.batch([{ request: 1, action: "submit" }]);
    assertEquals(
      (await c.answer("run"))[1],
      "Every request ended in its expected state.",
    );
    const failures = await c.answer("failures");
    assertEquals(failures.length, 1);
    assert(
      /^No action failed or was skipped in the last capture triage run, .* UTC \(1 done\)\.$/
        .test(failures[0]),
      failures[0],
    );
  });
});
