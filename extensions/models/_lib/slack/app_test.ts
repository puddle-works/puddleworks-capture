// The Slack app against a fake Slack and the real Capture methods on a fake
// swamp, so Capture's own rules decide every step.
import { describe, expect, it } from "../domain/test_bdd.ts";
import { goodSpec, releasingResult } from "../domain/test_fixtures.ts";
import { FakeSwamp } from "../capture/fake_swamp.ts";
import { fromResource, toPerson } from "../capture/swamp_store.ts";
import { model } from "../../capture.ts";
import { allowedActions, readyToPropose } from "../domain/allowed.ts";
import { SURFACE_STEPS } from "../capture/surface_steps.ts";
import { CaptureRefusal, createApp, type ThreadRecord } from "./app.ts";

const SLACK_EMAILS: Record<string, string> = {
  U_SOL: "sol@example.com",
  U_OLIVE: "olive@example.com",
  U_BEA: "bea@example.com",
  U_EVE: "eve@example.com",
};

function setup() {
  const swamp = new FakeSwamp();
  const context = swamp.context(model.globalArguments.parse({}));
  const calls: { method: string; body: Record<string, unknown> }[] = [];
  let ts = 0;
  const slack = (method: string, body: Record<string, unknown>) => {
    calls.push({ method, body });
    if (method === "users.info") {
      const email = SLACK_EMAILS[body.user as string];
      return Promise.resolve({ ok: true, user: { profile: { email } } });
    }
    if (method === "chat.postMessage") {
      return Promise.resolve({ ok: true, channel: "C1", ts: `${++ts}.0` });
    }
    return Promise.resolve({ ok: true });
  };
  const ran: { method: string; input: Record<string, unknown> }[] = [];
  const capture = async (method: string, input: Record<string, unknown>) => {
    ran.push({ method, input });
    const m = model.methods[method as keyof typeof model.methods];
    try {
      // deno-lint-ignore no-explicit-any
      await (m.execute as any)(m.arguments.parse(input), context);
    } catch (e) {
      throw new CaptureRefusal(String((e as Error).message));
    }
  };
  const read = {
    requests: () =>
      Promise.resolve(
        swamp.latest().filter((r) => r.specName === "request").map((r) =>
          fromResource(structuredClone(r.attributes))
        ),
      ),
    people: () =>
      Promise.resolve(
        swamp.latest().filter((r) => r.specName === "person").map((r) =>
          toPerson(r.attributes)
        ),
      ),
  };
  const saved = new Map<string, ThreadRecord>();
  const threads = {
    all: () => [...saved.values()],
    save: (t: ThreadRecord) => {
      saved.set(t.requestId, t);
      return Promise.resolve();
    },
  };
  const standIns: { requestId: string; as: string; point?: string }[] = [];
  const app = createApp({
    slack,
    capture,
    read,
    threads,
    log: () => {},
    runStandIn: (requestId, as, point) => {
      standIns.push({ requestId, as, point });
      return Promise.resolve();
    },
  }, {
    channel: "C1",
    agents: {
      builderAs: "builder-agent@example.com",
      requesterAs: "requester-agent@example.com",
    },
  });

  const add = (input: Record<string, unknown>) => capture("add_person", input);
  const press = (user: string, action: string, value: string) =>
    app.handle({
      type: "interactive",
      envelope_id: "e",
      payload: {
        type: "block_actions",
        user: { id: user },
        trigger_id: "t",
        actions: [{ action_id: `capture:${action}`, value }],
      },
    });
  const send = (
    user: string,
    callback: string,
    values: Record<string, string>,
    meta: Record<string, string> = {},
  ) =>
    app.handle({
      type: "interactive",
      envelope_id: "e",
      payload: {
        type: "view_submission",
        user: { id: user },
        view: {
          id: `V${Math.random()}`,
          callback_id: `capture:${callback}`,
          private_metadata: JSON.stringify(meta),
          state: {
            values: Object.fromEntries(
              Object.entries(values).map(([k, v]) => [k, { v: { value: v } }]),
            ),
          },
        },
      },
    });
  const reply = (user: string, thread: ThreadRecord, text: string) =>
    app.handle({
      type: "events_api",
      envelope_id: "e",
      payload: {
        event: {
          type: "message",
          user,
          channel: thread.channel,
          thread_ts: thread.ts,
          text,
        },
      },
    });
  /** The buttons the last message to `user` offered. */
  const buttons = (user: string) => {
    const last = calls.findLast((c) =>
      c.method === "chat.postEphemeral" && c.body.user === user
    );
    const blocks = (last?.body.blocks ?? []) as {
      type: string;
      elements?: { text: { text: string } }[];
    }[];
    return blocks.filter((b) => b.type === "actions").flatMap((b) =>
      b.elements!.map((e) => e.text.text)
    );
  };
  const lastSaid = (user: string) =>
    String(
      calls.findLast((c) =>
        c.method === "chat.postEphemeral" && c.body.user === user
      )?.body.text,
    );
  const threadPosts = () =>
    calls.filter((c) => c.method === "chat.postMessage" && c.body.thread_ts)
      .map((c) => String(c.body.text));

  return {
    swamp,
    app,
    calls,
    capture,
    ran,
    read,
    threads,
    standIns,
    add,
    press,
    send,
    reply,
    buttons,
    lastSaid,
    threadPosts,
  };
}

/** Raises and submits a request as `user`; returns its id and thread. */
async function raised(t: ReturnType<typeof setup>, user: string) {
  await t.send(user, "raise", {
    title: "Stock counts",
    description: "We count stock every Friday.",
    currentProcess: "Paper",
    phrase: "",
  });
  const [stored] = await t.read.requests();
  await t.press(user, "submit", stored.request.id);
  return { id: stored.request.id, thread: t.threads.all()[0] };
}

describe("Capture in Slack", () => {
  it("refuses a Slack user who isn't in the people list, and runs nothing", async () => {
    const t = setup();
    await t.send("U_EVE", "raise", { title: "x", description: "y" });
    expect(t.lastSaid("U_EVE")).toContain("isn't in Capture's people list");
    expect(t.ran).toEqual([]);
  });

  it("acts as the person whose Slack email matches, whatever the payload says", async () => {
    const t = setup();
    await t.add({ email: "olive@example.com", name: "Olive Owner" });
    await t.app.handle({
      type: "interactive",
      envelope_id: "e",
      payload: {
        type: "view_submission",
        user: { id: "U_OLIVE" },
        view: {
          id: "V1",
          callback_id: "capture:raise",
          private_metadata: JSON.stringify({ as: "bea@example.com" }),
          state: {
            values: {
              title: { v: { value: "Stock" } },
              description: { v: { value: "d" } },
              as: { v: { value: "bea@example.com" } },
            },
          },
        },
      },
    });
    expect(t.ran.at(-1)?.input.as).toBe("olive@example.com");
  });

  it("gives each request one thread, and records replies in it on the request", async () => {
    const t = setup();
    await t.add({ email: "olive@example.com", name: "Olive Owner" });
    await t.add({ email: "bea@example.com", name: "Bea", builder: "true" });
    const { id, thread } = await raised(t, "U_OLIVE");
    expect(t.threads.all().length).toBe(1);
    await t.reply("U_OLIVE", thread, "It's for the Friday count.");
    await t.app.poll();
    const [stored] = await t.read.requests();
    expect(stored.request.id).toBe(id);
    expect(stored.request.messages.map((m) => [m.authorName, m.body])).toEqual(
      [["Olive Owner", "It's for the Friday count."]],
    );
    // Not posted back: it is already in the thread.
    expect(t.threadPosts().some((p) => p.includes("Friday count"))).toBe(false);
    // Someone not on the request can't reply onto it.
    await t.reply("U_BEA", thread, "Hello");
    expect(t.lastSaid("U_BEA")).toContain("aren't part of this request");
  });

  it("shows each role only its buttons, as Capture allows them", async () => {
    const t = setup();
    await t.add({ email: "olive@example.com", name: "Olive Owner" });
    await t.add({ email: "bea@example.com", name: "Bea", builder: "true" });
    const { id } = await raised(t, "U_OLIVE");
    await t.press("U_BEA", "actions", id);
    expect(t.buttons("U_BEA")).toEqual(["Join"]);
    await t.press("U_BEA", "join", id);
    expect(t.buttons("U_BEA")).toEqual(["Edit spec"]);
    await t.press("U_OLIVE", "actions", id);
    // Capture lets the owner write the spec too; an empty one isn't proposed.
    expect(t.buttons("U_OLIVE")).toEqual(["Withdraw", "Edit spec"]);
    await t.send("U_BEA", "editSpecification", {
      problemStatement: goodSpec.problemStatement,
      desiredOutcome: goodSpec.desiredOutcome,
      scopeIn: "Entering counts",
      criteria: "AC1: A count takes under a minute",
      examples: "what should I order this week => Each item to order",
      whenEmpty: "Nothing needs ordering.",
    }, { requestId: id });
    expect(t.buttons("U_BEA")).toEqual(["Propose", "Edit spec"]);
    await t.press("U_BEA", "propose", id);
    expect(t.buttons("U_BEA")).toEqual(["Ask for changes"]);
    await t.press("U_OLIVE", "actions", id);
    expect(t.buttons("U_OLIVE")).toEqual([
      "Ask for changes",
      "Agree",
      "Withdraw",
    ]);
    await t.press("U_OLIVE", "agree", `${id}|1`);
    expect(t.threadPosts()).toContain("*Agreed* (version 1)");
    await t.press("U_BEA", "actions", id);
    expect(t.buttons("U_BEA")).toEqual(["Start building", "Record build"]);
    // A different builder means no stand-in joins.
    expect(t.standIns).toEqual([]);
  });

  it("switches a spec to an app in the spec form, hiding and not needing the recipe fields", async () => {
    const t = setup();
    await t.add({ email: "olive@example.com", name: "Olive Owner" });
    await t.add({ email: "bea@example.com", name: "Bea", builder: "true" });
    const { id } = await raised(t, "U_OLIVE");
    await t.press("U_BEA", "join", id);
    await t.press("U_BEA", "editSpecification", id);
    type Block = {
      block_id: string;
      element: {
        initial_option?: unknown;
        options?: { text: { text: string }; value: string }[];
      };
    };
    const opened = t.calls.findLast((c) => c.method === "views.open")!;
    const view = opened.body.view as {
      blocks: Block[];
      private_metadata: string;
    };
    const ids = (blocks: Block[]) => blocks.map((b) => b.block_id);
    // Every request starts as a recipe.
    expect(view.blocks[0].block_id).toBe("kind");
    expect(view.blocks[0].element.initial_option).toMatchObject({
      value: "recipe",
    });
    // An app spec is shown as general requirements; it is stored as app (#131).
    expect(view.blocks[0].element.options?.map((o) => [o.value, o.text.text]))
      .toEqual([
        ["recipe", "A recipe, answered through puddlerouter"],
        ["app", "General requirements, released on the acceptance test"],
      ]);
    expect(ids(view.blocks)).toContain("examples");
    const state = {
      values: {
        kind: { "capture:specKind": { selected_option: { value: "app" } } },
        problemStatement: { v: { value: goodSpec.problemStatement } },
      },
    };
    await t.app.handle({
      type: "interactive",
      envelope_id: "e",
      payload: {
        type: "block_actions",
        user: { id: "U_BEA" },
        trigger_id: "t",
        view: {
          id: "V1",
          hash: "h1",
          callback_id: "capture:editSpecification",
          private_metadata: view.private_metadata,
          state,
        },
        actions: [{
          action_id: "capture:specKind",
          block_id: "kind",
          selected_option: { value: "app" },
        }],
      },
    });
    const updated = t.calls.findLast((c) => c.method === "views.update")!;
    expect(updated.body).toMatchObject({ view_id: "V1", hash: "h1" });
    const shown = (updated.body.view as { blocks: Block[] }).blocks;
    for (const recipe of ["examples", "whenEmpty", "pieces"]) {
      expect(ids(shown).includes(recipe)).toBe(false);
    }
    expect(ids(shown)).toContain("criteria");
    await t.app.handle({
      type: "interactive",
      envelope_id: "e",
      payload: {
        type: "view_submission",
        user: { id: "U_BEA" },
        view: {
          id: "V1",
          callback_id: "capture:editSpecification",
          private_metadata: view.private_metadata,
          state: {
            values: {
              ...state.values,
              desiredOutcome: { v: { value: goodSpec.desiredOutcome } },
              scopeIn: { v: { value: "Entering counts" } },
              criteria: { v: { value: "AC1: A count takes under a minute" } },
            },
          },
        },
      },
    });
    const [stored] = await t.read.requests();
    const spec = stored.request.specifications.at(-1)!.content;
    expect(spec.kind).toBe("app");
    expect(spec.recipe).toBe(undefined);
    // With no recipe example, it can still be proposed.
    expect(t.buttons("U_BEA")).toContain("Propose");
  });

  it("offers or names every step Capture allows, at each point of a request", async () => {
    const t = setup();
    await t.add({ email: "olive@example.com", name: "Olive Owner" });
    await t.add({ email: "bea@example.com", name: "Bea", builder: "true" });
    /** Steps Capture allows `user` that their last message neither offered nor named. */
    const left = async (user: string, id: string) => {
      await t.press(user, "actions", id);
      const people = await t.read.people();
      const person = people.find((p) => p.email === SLACK_EMAILS[user])!;
      const stored = (await t.read.requests()).find((s) =>
        s.request.id === id
      )!;
      const last = t.calls.findLast((c) =>
        c.method === "chat.postEphemeral" && c.body.user === user
      )!;
      const shown = JSON.stringify(last.body.blocks);
      return allowedActions(stored.request, person).filter((a) =>
        // A reply in the thread is how Slack posts a message.
        a !== "message" && !shown.includes(`"capture:${a}"`) &&
        !shown.includes(SURFACE_STEPS[a].label) &&
        // Held back until it would be accepted.
        (a !== "propose" || readyToPropose(stored.request))
      );
    };
    const { id } = await raised(t, "U_OLIVE");
    expect(await left("U_OLIVE", id)).toEqual([]);
    await t.press("U_BEA", "join", id);
    await t.send("U_BEA", "editSpecification", {
      problemStatement: goodSpec.problemStatement,
      desiredOutcome: goodSpec.desiredOutcome,
      scopeIn: "Entering counts",
      criteria: "AC1: A count takes under a minute",
      examples: "what should I order this week => Each item to order",
      whenEmpty: "Nothing needs ordering.",
    }, { requestId: id });
    await t.press("U_BEA", "propose", id);
    await t.press("U_OLIVE", "agree", `${id}|1`);
    expect(await left("U_OLIVE", id)).toEqual([]);
    expect(await left("U_BEA", id)).toEqual([]);
    expect(t.buttons("U_BEA")).toContain("Start building");
    await t.press("U_BEA", "startBuilding", id);
    expect(t.threadPosts()).toContain("*Building*");
    expect(await left("U_BEA", id)).toEqual([]);
  });

  it("posts a failed router test into the request's thread", async () => {
    const t = setup();
    await t.add({ email: "olive@example.com", name: "Olive Owner" });
    await t.add({ email: "bea@example.com", name: "Bea", builder: "true" });
    const { id } = await raised(t, "U_OLIVE");
    await t.press("U_BEA", "join", id);
    await t.ran.length; // keep order
    const capture = async (method: string, input: Record<string, unknown>) => {
      const m = model.methods[method as keyof typeof model.methods];
      // deno-lint-ignore no-explicit-any
      await (m.execute as any)(
        m.arguments.parse(input),
        t.swamp.context(model.globalArguments.parse({})),
      );
    };
    await capture("edit_specification", {
      as: "bea@example.com",
      id,
      specification: goodSpec,
    });
    await capture("propose", { as: "bea@example.com", id });
    await capture("agree", { as: "olive@example.com", id, version: 1 });
    const result = {
      apiVersion: "puddleworks.dev/build-result/v2",
      kind: "BuildResult",
      name: "stock-counts",
      extension: "@example/stock-counts",
      entryPointRef: "@example/stock-counts",
      repository: "https://github.com/example/stock-counts",
      buildRef: "main",
      pullRequest: "https://github.com/example/stock-counts/pull/1",
      source: {
        url: `http://127.0.0.1:3002/requests/${id}`,
        version: 1,
        specHash: (await t.read.requests())[0].request.agreements[0].specHash,
      },
      published: { version: "2026.11.22.1", visibility: "public" },
      examples: [{ phrase: "what should I order this week", passed: true }],
      recipe: {
        id: "stock-counts",
        phrases: ["what should I order this week"],
        empty: "Nothing needs ordering.",
      },
      builtAt: "2026-11-22T10:00:00.000Z",
    };
    await t.send("U_BEA", "recordBuildResult", {
      result: JSON.stringify(result),
    }, { requestId: id });
    expect(t.threadPosts()).toContain("*Building*");
    await capture("record_router_test", {
      as: "olive@example.com",
      id,
      version: "2026.11.22.1",
      results: [{
        phrase: "what should I order this week",
        outcome: "not-answered",
        note: "went to Claude",
      }],
    });
    await t.app.poll();
    expect(t.threadPosts().at(-1)).toBe(
      ":x: Router test of 2026.11.22.1 failed: “what should I order this week” (went to Claude) wasn't answered.",
    );
  });

  it("brings in the builder agent before Agreed when one person is both, and the requester agent after", async () => {
    const t = setup();
    await t.add({
      email: "sol@example.com",
      name: "Sol Solo",
      builder: "true",
    });
    await t.add({
      email: "builder-agent@example.com",
      name: "Builder agent",
      standIn: "builder",
    });
    await t.add({
      email: "requester-agent@example.com",
      name: "Requester agent",
      standIn: "requester",
    });
    const { id, thread } = await raised(t, "U_SOL");
    expect(t.standIns.at(-1)).toEqual({
      requestId: id,
      as: "builder-agent@example.com",
      point: "clarify",
    });
    // The agent's turn, as the workflow records it, reaches the thread under its own name.
    await t.ran.length;
    const m = model.methods.record_stand_in_turn;
    // deno-lint-ignore no-explicit-any
    await (m.execute as any)(
      m.arguments.parse({
        as: "builder-agent@example.com",
        id,
        turn: {
          messages: [{ kind: "comment", body: "Who counts, and when?" }],
          specification: goodSpec,
          propose: true,
        },
      }),
      t.swamp.context(model.globalArguments.parse({})),
    );
    await t.app.poll();
    const posted = t.calls.findLast((c) =>
      c.method === "chat.postMessage" && c.body.thread_ts === thread.ts
    );
    expect([posted?.body.username, posted?.body.text]).toEqual([
      "Builder agent (stand-in)",
      "Who counts, and when?",
    ]);
    await t.press("U_SOL", "actions", id);
    expect(t.buttons("U_SOL")).toEqual([
      "Ask for changes",
      "Agree",
      "Withdraw",
    ]);
    await t.press("U_SOL", "agree", `${id}|1`);
    await t.reply("U_SOL", thread, "Starting on it now.");
    expect(t.standIns.at(-1)?.as).toBe("requester-agent@example.com");
  });
  it("agrees only to the version the Agree button showed", async () => {
    const t = setup();
    await t.add({ email: "olive@example.com", name: "Olive Owner" });
    await t.add({ email: "bea@example.com", name: "Bea", builder: "true" });
    const { id } = await raised(t, "U_OLIVE");
    const ctx = t.swamp.context(model.globalArguments.parse({}));
    const run = async (method: string, input: Record<string, unknown>) => {
      const m = model.methods[method as keyof typeof model.methods];
      // deno-lint-ignore no-explicit-any
      await (m.execute as any)(m.arguments.parse(input), ctx);
    };
    await t.press("U_BEA", "join", id);
    await run("edit_specification", {
      as: "bea@example.com",
      id,
      specification: goodSpec,
    });
    await run("propose", { as: "bea@example.com", id });
    await t.press("U_OLIVE", "actions", id);
    // Sent back and proposed again as version 2 while the button is on screen.
    await run("request_changes", { as: "bea@example.com", id, note: "x" });
    await run("edit_specification", {
      as: "bea@example.com",
      id,
      specification: { ...goodSpec, constraints: ["Two stockrooms"] },
    });
    await run("propose", { as: "bea@example.com", id });
    await t.press("U_OLIVE", "agree", `${id}|1`);
    const [stored] = await t.read.requests();
    expect(stored.request.status).toBe("ready_for_agreement");
    expect(t.lastSaid("U_OLIVE")).toContain("Version 1");
  });

  it("takes an app to Released in Slack alone, the acceptance test as one line per criterion", async () => {
    const t = setup();
    await t.add({ email: "olive@example.com", name: "Olive Owner" });
    await t.add({ email: "bea@example.com", name: "Bea", builder: "true" });
    const { id } = await raised(t, "U_OLIVE");
    await t.press("U_BEA", "join", id);
    // An app spec, as the spec form's Kind choice saves it.
    const { recipe: _, ...noRecipe } = goodSpec;
    await t.capture("edit_specification", {
      as: "bea@example.com",
      id,
      specification: { ...noRecipe, kind: "app" },
    });
    await t.press("U_BEA", "propose", id);
    await t.press("U_OLIVE", "agree", `${id}|1`);
    await t.press("U_BEA", "startBuilding", id);
    const { examples: _e, recipe: _r, ...result } = releasingResult({
      source: {
        url: `http://127.0.0.1:3002/requests/${id}`,
        version: 1,
        specHash: (await t.read.requests())[0].request.agreements[0].specHash,
      },
    });
    await t.send("U_BEA", "recordBuildResult", {
      result: JSON.stringify(result),
    }, { requestId: id });
    await t.press("U_OLIVE", "actions", id);
    expect(t.buttons("U_OLIVE")).toContain("Record acceptance test");

    await t.press("U_OLIVE", "recordAcceptanceTest", id);
    type Block = {
      block_id: string;
      optional?: boolean;
      label: { text: string };
      element: {
        type: string;
        initial_value?: string;
        options?: { value: string }[];
      };
    };
    const opened = t.calls.findLast((c) => c.method === "views.open")!;
    const view = opened.body.view as {
      callback_id: string;
      blocks: Block[];
      private_metadata: string;
    };
    expect(view.callback_id).toBe("capture:recordAcceptanceTest");
    const byId = (bid: string) => view.blocks.find((b) => b.block_id === bid)!;
    // The version starts as the latest published build's, and can be edited.
    expect(byId("version").element).toMatchObject({
      type: "plain_text_input",
      initial_value: "2026.10.23.1",
    });
    // One line per criterion: an outcome it needs, and a note it doesn't.
    goodSpec.acceptanceCriteria.forEach((c, i) => {
      expect(byId(`outcome-${i}`).label.text).toBe(`${c.id}: ${c.text}`);
      expect(byId(`outcome-${i}`).optional).toBe(false);
      expect(byId(`outcome-${i}`).element.options!.map((o) => o.value))
        .toEqual(["passed", "failed"]);
      expect(byId(`note-${i}`).optional).toBe(true);
    });
    const submit = (outcomes: (string | null)[]) =>
      t.app.handle({
        type: "interactive",
        envelope_id: "e",
        payload: {
          type: "view_submission",
          user: { id: "U_OLIVE" },
          view: {
            id: "V1",
            callback_id: view.callback_id,
            private_metadata: view.private_metadata,
            state: {
              values: {
                version: { v: { value: "2026.10.23.1" } },
                ...Object.fromEntries(outcomes.flatMap((o, i) => [
                  [`outcome-${i}`, {
                    v: { selected_option: o ? { value: o } : null },
                  }],
                  [`note-${i}`, { v: { value: i === 0 ? "Took 40s" : "" } }],
                ])),
              },
            },
          },
        },
      });
    // Every line needs an outcome before it is saved.
    await submit(["passed", null]);
    expect(t.lastSaid("U_OLIVE")).toContain("AC2");
    expect((await t.read.requests())[0].request.status).toBe("building");
    await submit(["passed", "passed"]);
    const [stored] = await t.read.requests();
    expect(stored.request.status).toBe("released");
    expect(stored.request.acceptanceTests?.at(-1)?.results).toEqual([
      { criterionId: "AC1", outcome: "passed", note: "Took 40s" },
      { criterionId: "AC2", outcome: "passed", note: null },
    ]);
  });

  it("records a router test as one line per agreed phrase, the version filled in", async () => {
    const t = setup();
    await t.add({ email: "olive@example.com", name: "Olive Owner" });
    await t.add({ email: "bea@example.com", name: "Bea", builder: "true" });
    const { id } = await raised(t, "U_OLIVE");
    await t.press("U_BEA", "join", id);
    await t.capture("edit_specification", {
      as: "bea@example.com",
      id,
      specification: goodSpec,
    });
    await t.press("U_BEA", "propose", id);
    await t.press("U_OLIVE", "agree", `${id}|1`);
    await t.send("U_BEA", "recordBuildResult", {
      result: JSON.stringify(releasingResult({
        source: {
          url: `http://127.0.0.1:3002/requests/${id}`,
          version: 1,
          specHash: (await t.read.requests())[0].request.agreements[0]
            .specHash,
        },
      })),
    }, { requestId: id });
    await t.press("U_OLIVE", "recordRouterTest", id);
    const view = t.calls.findLast((c) => c.method === "views.open")!.body
      .view as {
        blocks: {
          block_id: string;
          label: { text: string };
          element: { initial_value?: string; options?: { value: string }[] };
        }[];
      };
    const phrases = goodSpec.recipe!.examples.map((e) => e.phrase);
    expect(
      view.blocks.filter((b) => b.block_id.startsWith("outcome-")).map((
        b,
      ) => b.label.text),
    ).toEqual(phrases);
    expect(view.blocks[0]).toMatchObject({
      block_id: "version",
      element: { initial_value: "2026.10.23.1" },
    });
    expect(view.blocks[1].element.options!.map((o) => o.value)).toEqual([
      "answered",
      "answered-after-yes",
      "not-answered",
    ]);
  });

  it("records a build only from JSON or an https URL, for the thread's request", async () => {
    const t = setup();
    await t.add({ email: "olive@example.com", name: "Olive Owner" });
    await t.add({ email: "bea@example.com", name: "Bea", builder: "true" });
    const { id } = await raised(t, "U_OLIVE");
    const before = t.ran.length;
    for (const result of ["/etc/passwd", "../secrets.json"]) {
      await t.send("U_BEA", "recordBuildResult", { result }, { requestId: id });
      expect(t.lastSaid("U_BEA")).toContain("https URL or its JSON");
    }
    await t.send("U_BEA", "recordBuildResult", {
      result: JSON.stringify({ source: { url: "http://x/requests/other" } }),
    }, { requestId: id });
    expect(t.lastSaid("U_BEA")).toContain("another request");
    expect(t.ran.length).toBe(before);
  });
});
