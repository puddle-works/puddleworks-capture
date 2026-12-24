// The Capture app (extensions/apps/capture) only reads, and sends nothing
// anywhere: Capture holds people's emails. The dashboard lets an app fetch
// from any https site, so the app's own page policy and source must not.
import { assert, assertEquals, assertThrows } from "@std/assert";
import { dirname, join } from "@std/path";
import {
  agreedRequest,
  builder,
  discussingRequest,
  owner,
  releasingResult,
  stranger,
  T2,
} from "../extensions/models/_lib/domain/test_fixtures.ts";
import { recordBuildResult } from "../extensions/models/_lib/domain/build.ts";
import { renderToString } from "npm:preact-render-to-string@6.8.2";
import {
  namedSteps,
  offeredButtons,
  recentChanges,
  stepCommand,
  STEPS,
  stepsFor,
  StepsPanel,
} from "../extensions/apps/capture/src/steps.ts";
import {
  APP_STEPS,
  type AppStep,
  appStepCall,
} from "../extensions/models/_lib/capture/app_steps.ts";
import { SURFACE_STEPS } from "../extensions/models/_lib/capture/surface_steps.ts";
import { readyToPropose } from "../extensions/models/_lib/domain/allowed.ts";
import { catchUpsDue } from "../extensions/apps/capture/src/catch_up.ts";
import { model as requestsModel } from "../extensions/models/capture.ts";
import {
  followStep,
  type StepEvent,
} from "../extensions/apps/capture/src/step_events.ts";

const app = join(import.meta.dirname!, "../extensions/apps/capture");
const read = (path: string) =>
  Deno.readTextFileSync(path.startsWith("/") ? path : join(app, path));

// The app is type-checked and tested with Deno, as the rest is (#112). Bun
// stays only because swamp app build runs Vite with it and the publish audit
// reads bun.lock, so the app's package.json holds only what the build needs.
Deno.test("the app is type-checked with Deno, and Bun only builds it", () => {
  const pkg = JSON.parse(read("package.json"));
  assertEquals(Object.keys(pkg.scripts ?? {}).sort(), ["build", "dev"]);
  assertEquals(Object.keys(pkg.devDependencies ?? {}).sort(), ["vite"]);
  assert(!read("bun.lock").includes("@types/bun"));
  const ci = Deno.readTextFileSync(
    join(app, "../../../.github/workflows/ci.yml"),
  );
  assert(!ci.includes("bun run check"), "CI still checks with tsc");
  assert(ci.includes("deno check --frozen extensions/apps/capture/src/"));
});

// The app runs only the workflow that acts as the run's own login, never a
// method, which would let it say who acts with `as`.
Deno.test("the app reads data and runs only the step workflow", () => {
  const yaml = read("app.yaml");
  const field = (name: string) =>
    new RegExp(`^${name}:\\s*(.*)$`, "m").exec(yaml)?.[1]?.trim();
  assertEquals(field("capabilities"), "[data:read]");
  assertEquals(field("run"), '["@puddleworks/capture-app-step"]');
  assertEquals(field("methods"), "[]");
  const workflow = Deno.readTextFileSync(
    join(app, "../../../workflows/workflow-capture-app-step.yaml"),
  );
  assert(workflow.includes("principal: ${{ run.initiatedBy }}"));
  // A stand-in's turn runs only when Capture says one is due.
  assert(workflow.includes("guard: ${{ !steps.next.outputs.due }}"));
  assert(
    workflow.includes('workflowIdOrName: "@puddleworks/capture-stand-in"'),
  );
  // The turn gets the timeout Capture's standInTurnMinutes gives it.
  assert(
    workflow.includes(
      "turnTimeoutMs: ${{ steps.next.outputs.turnTimeoutMs }}",
    ),
  );
  assert(!/^\s+(as|principal):\s*$/m.test(workflow.split("jobs:")[0]));
  // The request is freed however the turn ended, but release runs only once
  // next has said a turn was due: a failed step leaves next without outputs.
  const release = workflow.slice(workflow.indexOf("- name: release"));
  assert(/- step: next\s+condition:\s+type: succeeded/.test(release));
  assert(/- step: stand_in\s+condition:\s+type: always/.test(release));
});

// A turn stops at its own timeout, so it never outlasts its claim on the
// request, and nothing serve-wide has to cap it.
Deno.test("a stand-in's turn passes its timeout to the agent", () => {
  const workflow = Deno.readTextFileSync(
    join(app, "../../../workflows/workflow-capture-stand-in.yaml"),
  );
  const answer = workflow.slice(workflow.indexOf("- name: answer"));
  // The lower of Capture's limit and the agent's own wallTimeoutMs setting
  // wins (#73); an agent without that setting gets Capture's.
  const own = "model[inputs.agent].definition.globalArguments";
  assert(
    answer.includes(
      `wallTimeoutMs: '\${{ "wallTimeoutMs" in ${own} && ${own}.wallTimeoutMs < inputs.turnTimeoutMs ? ${own}.wallTimeoutMs : inputs.turnTimeoutMs }}'`,
    ),
    answer,
  );
  // Run by hand or from Slack, it gets the same 25 minutes as the default.
  assert(
    /turnTimeoutMs:\s+type: integer[\s\S]*?default: 1500000/.test(workflow),
  );
});

// A stand-in not yet on the request may record usage only while the rule
// gives it a turn at the request's current point, so its usage waits for its
// turn to be recorded (#138). It still runs if the turn was refused.
Deno.test("a stand-in's usage is recorded after its turn, however that went", () => {
  const workflow = Deno.readTextFileSync(
    join(app, "../../../workflows/workflow-capture-stand-in.yaml"),
  );
  const usage = workflow.slice(workflow.indexOf("- name: record_usage"));
  const waits = usage.slice(usage.indexOf("dependsOn:"));
  assert(
    /- step: answer\s+condition:\s+type: succeeded/.test(waits),
    waits,
  );
  assert(
    /- step: record_turn\s+condition:\s+type: always/.test(waits),
    waits,
  );
});

// The agent contract (README, "Stand-in agents"): only parsedResponse is
// sure to be there. swamp fails a step whose expression reads an output key
// that isn't, so the usage step reads the rest only when the agent gave it.
Deno.test("the stand-in and review workflows read only parsedResponse for sure", () => {
  for (
    const [file, step] of [["stand-in", "answer"], ["review-spec", "review"]]
  ) {
    const workflow = Deno.readTextFileSync(
      join(app, `../../../workflows/workflow-capture-${file}.yaml`),
    );
    const outputs = [
      ...workflow.matchAll(
        new RegExp(`steps\\.${step}\\.outputs\\.(\\w+)(.{0,40})`, "g"),
      ),
    ];
    assert(outputs.length > 0, file);
    for (const [read, name] of outputs) {
      if (name === "parsedResponse") continue;
      const guarded = new RegExp(
        `"\\$\\{\\{ has\\(steps\\.${step}\\.outputs\\.${name}\\) \\? steps\\.${step}\\.outputs\\.${name} : null \\}\\}"`,
      );
      assert(guarded.test(workflow), `${file}: ${read}`);
    }
  }
});

Deno.test("the app's page lets it connect to and load from no site", () => {
  const policy = /http-equiv="Content-Security-Policy"\s+content="([^"]*)"/
    .exec(read("index.html"))?.[1] ?? "";
  const directives = new Map(
    policy.split(";").map((d) => d.trim().split(/\s+/)).map((
      [name, ...sources],
    ) => [name, sources.join(" ")]),
  );
  assertEquals(directives.get("connect-src"), "'none'");
  assertEquals(directives.get("img-src"), "data:");
});

// The policy can't stop navigation: swamp lets an app open a tab outside its
// sandbox, so code that opens one or moves a window could carry data in the
// address. Links a person follows are the page's own. Allowed addresses:
// namespaces and schema ids, the registry link the page shows for a build,
// and zod's IPv6 check, which parses `http://[...]` without loading it.
const egress =
  /\bfetch\s*\(|WebSocket|XMLHttpRequest|EventSource|sendBeacon|new\s+Image\b|\bwindow\.open\b|\bopen\s*\(|\blocation\b|https?:\/\/(?!(www\.)?(w3\.org|json-schema\.org)\/|swamp-club\.com\/extensions\/|\[)/;

/** The app's source and every module it reaches by relative import. */
function bundled(): string[] {
  const queue = [...Deno.readDirSync(join(app, "src"))]
    .filter((e) => e.isFile && /\.tsx?$/.test(e.name))
    .map((e) => join(app, "src", e.name));
  const seen = new Set<string>();
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const [, spec] of read(file).matchAll(/from\s+"(\.[^"]+)"/g)) {
      if (/\.tsx?$/.test(spec)) queue.push(join(dirname(file), spec));
    }
  }
  return [...seen];
}

Deno.test("the app's code calls no site and navigates nowhere", () => {
  const files = bundled();
  // Its source, the shared page and the domain rules it renders with.
  assert(files.some((f) => f.endsWith("_lib/web/page/view.ts")));
  assert(files.some((f) => f.includes("_lib/domain/")));
  const hits = files.filter((file) => {
    // Comments may name a site; code may not.
    const code = read(file).replace(/^\s*(\/\/|\*|\/\*).*$/gm, "");
    return egress.test(code);
  });
  assertEquals(hits, []);
});

/** Whether `dir` has a dist/ at all; any error but its absence throws. */
function hasDist(dir: string): boolean {
  try {
    Deno.statSync(join(dir, "dist"));
    return true;
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) return false;
    throw e;
  }
}

/**
 * The built app's scripts, or undefined when `dir` has no dist/ at all.
 * Once dist/ is there, a missing or unreadable dist/assets throws, so a broken
 * build fails the check instead of skipping it (T2).
 */
function builtScripts(dir: string): string[] | undefined {
  if (!hasDist(dir)) return undefined;
  const assets = join(dir, "dist/assets");
  return [...Deno.readDirSync(assets)].filter((e) => e.name.endsWith(".js"))
    .map((e) => join(assets, e.name));
}

Deno.test("a missing dist/ skips the built-app check, and a broken one fails it (T2)", () => {
  const dir = Deno.makeTempDirSync();
  try {
    assertEquals(builtScripts(dir), undefined);
    Deno.mkdirSync(join(dir, "dist"));
    Deno.writeTextFileSync(join(dir, "dist/index.html"), "");
    assertThrows(() => builtScripts(dir), Deno.errors.NotFound);
    Deno.writeTextFileSync(join(dir, "dist/assets"), "");
    assertThrows(() => builtScripts(dir));
    Deno.removeSync(join(dir, "dist/assets"));
    Deno.mkdirSync(join(dir, "dist/assets"));
    Deno.writeTextFileSync(join(dir, "dist/assets/a.js"), "");
    Deno.writeTextFileSync(join(dir, "dist/assets/a.css"), "");
    assertEquals(builtScripts(dir), [join(dir, "dist/assets/a.js")]);
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
});

Deno.test({
  name: "the built app calls no site and navigates nowhere",
  ignore: !hasDist(app),
  fn: () => {
    const built = builtScripts(app)!;
    assert(built.length > 0, "dist/assets has no JavaScript");
    assertEquals(built.filter((file) => egress.test(read(file))), []);
  },
});

// What Slack announces, shown in the app as Recent changes, and each person's
// steps as Capture's rules give them.
Deno.test("recent changes are announced moves and failed router tests", () => {
  const request = agreedRequest();
  request.transitions.push(
    // Not a move, so not announced.
    { ...request.transitions.at(-1)!, from: "agreed", to: "agreed" },
  );
  request.routerTests = [{
    version: "2026.10.23.1",
    results: [
      { phrase: "what needs counting", outcome: "not-answered", note: null },
    ],
    recordedBy: owner.userId,
    recordedAt: "2026-10-23T12:00:00.000Z",
  }];
  const stored = {
    request,
    version: 1,
    idempotencyKeys: [],
    before: null,
    legacy: null,
    number: 7,
  };
  assertEquals(
    recentChanges([stored]).map((c) => [c.at, c.text]),
    [
      [
        "2026-10-23T12:00:00.000Z",
        "Router test of 2026.10.23.1 failed: “what needs counting” wasn't answered",
      ],
      [T2, "Agreed (version 1)"],
    ],
  );
  assertEquals(
    stepCommand("capture", stored, owner, "export"),
    `swamp behavior run capture export_outcome_spec --input id=7 --input as=${owner.email}`,
  );
  assert(stepsFor(stored, owner).includes("export"));
  assertEquals(stepsFor(stored, stranger), []);
});

Deno.test("each step names a method of the requests behavior", () => {
  const methods = Object.keys(requestsModel.methods);
  const missing = Object.values(STEPS).map(({ method }) => method)
    .filter((m) => !methods.includes(m));
  assertEquals(missing, []);
});

Deno.test("the spec form has a Kind choice, and an app hides the recipe fields", () => {
  const request = discussingRequest();
  const stored = {
    request,
    version: 1,
    idempotencyKeys: [],
    before: null,
    legacy: null,
    number: 7,
  };
  const form = (drafts: Record<string, string>) =>
    renderToString(StepsPanel({
      behavior: "capture",
      requests: [stored],
      people: [owner, builder],
      current: stored,
      acting: { kind: "signedIn", person: builder },
      picked: null,
      onViewer: () => {},
      state: { open: "editSpecification", drafts, busy: false, flash: null },
      send: () => {},
      onOpen: () => {},
      redraw: () => {},
    }));
  const recipe = form({});
  assert(recipe.includes('name="spec.kind"'));
  assert(/<option selected value="recipe"/.test(recipe));
  assert(/name="spec.examples"[^>]*required/.test(recipe));
  const app = form({ "spec.kind": "app" });
  assert(/<option selected value="app"/.test(app));
  // The app shares the Slack form's options: an app spec is shown as
  // general requirements, stored as app (#131).
  assert(
    app.includes(">General requirements, released on the acceptance test<"),
  );
  for (const field of ["examples", "whenEmpty", "pieces"]) {
    assert(!app.includes(`name="spec.${field}"`), field);
  }
  assert(app.includes('name="spec.criteria"'));
});

// Slack and the app take their steps from one list, so a step Capture allows
// is offered or named on both, and each one offered is one the app can run.
Deno.test("the app offers or names every step Capture allows, and can run each it offers", () => {
  for (
    const request of [discussingRequest(), agreedRequest(), {
      ...agreedRequest(),
      status: "building" as const,
    }]
  ) {
    const stored = {
      request,
      version: 1,
      idempotencyKeys: [],
      before: null,
      legacy: null,
      number: 7,
    };
    for (const person of [owner, { ...builder, isBuilder: true }]) {
      const offered = offeredButtons(stored, person);
      const named = namedSteps(stored, person);
      const left = stepsFor(stored, person).filter((a) =>
        a !== "message" && !offered.includes(a) && !named.includes(a) &&
        // Held back until it would be accepted.
        (a !== "propose" || readyToPropose(request))
      );
      assertEquals(left, [], `${request.status}, ${person.name}`);
      for (const step of offered) {
        assert(APP_STEPS.includes(step as AppStep), step);
        const call = appStepCall({
          step: step as AppStep,
          id: request.id,
          version: 1,
          note: "n",
          reason: "r",
          body: "b",
          questionId: "",
          result: `{"source":{"url":"https://c/requests/${request.id}"}}`,
          specification: "{}",
          title: "",
          description: "",
          currentProcess: "",
          phrase: "",
          idempotencyKey: "",
          testVersion: "1",
          results: "[]",
        }, person.email);
        assertEquals(call.method, SURFACE_STEPS[step].method);
      }
    }
  }
  assert(
    offeredButtons({
      request: agreedRequest(),
      version: 1,
      idempotencyKeys: [],
      before: null,
      legacy: null,
      number: 7,
    }, { ...builder, isBuilder: true }).includes("startBuilding"),
  );
});

Deno.test("the app-step workflow takes exactly the app's steps", () => {
  const workflow = Deno.readTextFileSync(
    join(app, "../../../workflows/workflow-capture-app-step.yaml"),
  );
  const listed = /step:\s+type: string\s+enum:\s+((?:- \w+\s+)+)/.exec(
    workflow,
  )?.[1].split(/\s+/).filter((w) => w && w !== "-") ?? [];
  assertEquals([...listed].sort(), [...APP_STEPS].sort());
});

Deno.test("a step's command quotes an email the shell would break on", () => {
  const stored = {
    request: agreedRequest(),
    version: 1,
    idempotencyKeys: [],
    before: null,
    legacy: null,
    number: 7,
  };
  assertEquals(
    stepCommand(
      "capture",
      stored,
      { ...owner, email: "o'brien@example.com" },
      "export",
    ),
    `swamp behavior run capture export_outcome_spec --input id=7 --input 'as=o'\\''brien@example.com'`,
  );
});

// A step's outcome, from its run's events. A stand-in's turn may follow in
// the same run, so the step is done once Capture has said whether one
// follows, and the app never waits for the turn.
Deno.test("a step is done once taken, before any stand-in's turn", async () => {
  async function* events(list: StepEvent[], thenHang = false) {
    yield* list;
    if (thenHang) await new Promise(() => {});
  }
  const started: StepEvent = { kind: "started", runId: "r1" };
  // The run goes on into the agent's turn; the app stops following.
  assertEquals(
    await followStep(events([
      started,
      { kind: "step_completed", stepId: "step" },
      { kind: "step_completed", stepId: "next" },
    ], true)),
    { ok: true, runId: "r1" },
  );
  // Capture's refusal of the step is what the app says.
  assertEquals(
    await followStep(events([
      started,
      { kind: "step_failed", stepId: "step", error: "Refused (not_allowed)" },
    ], true)),
    { ok: false, error: "Refused (not_allowed)" },
  );
  // The step was taken even when deciding on a stand-in fails.
  assertEquals(
    await followStep(events([
      started,
      { kind: "step_completed", stepId: "step" },
      { kind: "step_failed", stepId: "next", error: "boom" },
    ], true)),
    { ok: true, runId: "r1" },
  );
  // A nested run's events aren't the step's.
  assertEquals(
    await followStep(events([
      started,
      { kind: "started", runId: "child", parentRunId: "r1" },
      { kind: "step_failed", stepId: "prompt", error: "no turn" },
      { kind: "completed", run: { id: "r1", status: "failed", jobs: [] } },
    ])),
    { ok: false, error: "The step failed." },
  );
});

// Revisions and failed router tests recorded elsewhere: the app of the person
// who holds both roles runs the step workflow's catch-up step when a request
// has moved on from what Capture last noted for it, so a stand-in can answer
// as in Slack. Capture decides whether one does (app_stand_in).
Deno.test("the app catches up on its own one-person requests that moved on", () => {
  const solo = { ...owner, isBuilder: true };
  const agreed = agreedRequest();
  const mine = {
    request: {
      ...agreed,
      participants: agreed.participants.filter((p) =>
        p.userId === owner.userId
      ),
    },
    version: 1,
    idempotencyKeys: [],
    before: null,
    legacy: null,
    number: 7,
  };
  const shared = { ...mine, request: { ...agreed, id: "r-shared" } };
  const draft = {
    ...mine,
    request: { ...mine.request, id: "r-draft", status: "draft" as const },
  };
  const people = [solo, builder];
  const all = [mine, shared, draft];
  const at = (status: string, routerTests = 0) =>
    new Map([[mine.request.id, { routerTests, status }]]);
  // Never noted, as with stand-ins off: Capture notes a request once a step
  // is taken on it with them on, so the app runs nothing until then.
  assertEquals(catchUpsDue(all, people, new Map(), solo), []);
  assertEquals(catchUpsDue(all, people, at("agreed", 1), builder), []);
  assertEquals(catchUpsDue(all, people, at("agreed"), solo), []);
  assertEquals(catchUpsDue(all, people, at("agreed", 1), solo), [
    mine.request.id,
  ]);
  assertEquals(catchUpsDue(all, people, at("ready_for_agreement"), solo), [
    mine.request.id,
  ]);
});

Deno.test("the step workflow takes the app's catch-up step", () => {
  const workflow = Deno.readTextFileSync(
    join(app, "../../../workflows/workflow-capture-app-step.yaml"),
  );
  assert(/^\s+- catchUp$/m.test(workflow));
});

Deno.test("the router test form has one line per agreed phrase, each needing an outcome, and the version filled in", () => {
  const request = recordBuildResult(
    agreedRequest(),
    builder,
    releasingResult(),
    T2,
  );
  const stored = {
    request,
    version: 1,
    idempotencyKeys: [],
    before: null,
    legacy: null,
    number: 7,
  };
  assert(offeredButtons(stored, owner).includes("recordRouterTest"));
  const form = renderToString(StepsPanel({
    behavior: "capture",
    requests: [stored],
    people: [owner, builder],
    current: stored,
    acting: { kind: "signedIn", person: owner },
    picked: null,
    onViewer: () => {},
    state: { open: "recordRouterTest", drafts: {}, busy: false, flash: null },
    send: () => {},
    onOpen: () => {},
    redraw: () => {},
  }));
  // A text box, filled in with the latest published build, that can be edited.
  assert(/<input name="test.version" value="2026.10.23.1"/.test(form), form);
  const phrases = request.specifications[0].content.recipe!.examples;
  phrases.forEach(({ phrase }, i) => {
    assert(form.includes(phrase), phrase);
    assert(
      new RegExp(`<select name="test.outcome.${i}"[^>]*required`).test(form),
    );
    assert(form.includes(`name="test.note.${i}"`));
  });
  assert(form.includes('value="not-answered"'));
  // The app sends the test, and the step workflow records it as the owner.
  const call = appStepCall({
    step: "recordRouterTest",
    id: request.id,
    version: 0,
    note: "",
    reason: "",
    body: "",
    questionId: "",
    result: "",
    specification: "",
    title: "",
    description: "",
    currentProcess: "",
    phrase: "",
    idempotencyKey: "",
    testVersion: "2026.10.23.1",
    results:
      '[{"phrase":"what should I order this week","outcome":"answered"}]',
  }, owner.email);
  assertEquals(call, {
    method: "record_router_test",
    args: {
      as: owner.email,
      id: request.id,
      version: "2026.10.23.1",
      results:
        '[{"phrase":"what should I order this week","outcome":"answered"}]',
    },
  });
});
