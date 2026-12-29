// The requests behavior end to end against a fake swamp: arguments as the CLI
// sends them, data written by instance name, and errors in plain words.
import { describe, expect, it } from "./_lib/domain/test_bdd.ts";
import { goodSpec, releasingResult } from "./_lib/domain/test_fixtures.ts";
import { FakeSwamp } from "./_lib/capture/fake_swamp.ts";
import { searchCli } from "./_lib/capture/search_client.ts";
import { sha256 } from "./_lib/capture/services.ts";
import {
  specHashInput,
  SpecificationContentSchema,
} from "./_lib/domain/index.ts";
import { model } from "./capture.ts";

type MethodName = keyof typeof model.methods;

/** `swamp` is another run's data, to change the settings over it. */
function setup(
  globalArgs: Record<string, unknown> = {},
  repoDir?: string,
  swamp = new FakeSwamp(),
) {
  // No registry search unless a test asks for one, so none runs swamp.
  const context = swamp.context(
    model.globalArguments.parse({ searchRegistry: false, ...globalArgs }),
    repoDir,
  );
  async function run(method: MethodName, input: Record<string, unknown> = {}) {
    const m = model.methods[method];
    // deno-lint-ignore no-explicit-any
    const out = await (m.execute as any)(m.arguments.parse(input), context) as {
      dataHandles: { name: string }[];
    };
    swamp.checkHandles(out.dataHandles);
    return out;
  }
  return { swamp, run };
}

/** The stand-in settings, as on the Slack behavior: the agent, and who each stand-in is. */
const STAND_INS = {
  standInAgent: "stand-in-agent",
  builderAgentAs: "builder-agent@example.com",
  requesterAgentAs: "requester-agent@example.com",
};

async function people(run: ReturnType<typeof setup>["run"]) {
  await run("add_person", { email: "olive@example.com", name: "Olive Owner" });
  await run("add_person", {
    email: "bea@example.com",
    name: "Bea Builder",
    builder: "true",
  });
}

describe("@puddleworks/capture/requests", () => {
  it("declares its type, and spec names swamp accepts", () => {
    expect(model.type).toBe("@puddleworks/capture/requests");
    for (const spec of Object.keys(model.resources)) {
      expect(spec.includes("-")).toBe(false);
    }
  });

  it("upgrades existing instances to its version, keeping their settings", () => {
    const last = model.upgrades.at(-1)!;
    expect(last.toVersion).toBe(model.version);
    const old = { appUrl: "http://127.0.0.1:3002", defaultAs: "a@example.com" };
    expect(last.upgradeAttributes(old)).toEqual(old);
  });

  it("links exported specs to the viewer's port when appUrl is left out", () => {
    expect(model.globalArguments.parse({}).appUrl).toBe(
      "http://127.0.0.1:3002",
    );
  });

  it("uses a test store that refuses swamp's reserved data name latest", async () => {
    const context = new FakeSwamp().context({});
    let message = "";
    try {
      await context.writeResource("view", "latest", {});
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toMatch(/reserved/);
    expect((await context.writeResource("view", "view-latest", {})).name)
      .toBe("view-latest");
  });

  it("is at the version the manifest publishes", async () => {
    const manifest = await Deno.readTextFile(
      new URL("../../manifest.yaml", import.meta.url),
    );
    const published = manifest.match(/^version: "([^"]+)"$/m)?.[1];
    expect(model.version).toBe(published);
  });

  it("says who changed and their builder flag", async () => {
    const { swamp, run } = setup();
    await people(run);
    await run("update_person", {
      email: "bea@example.com",
      name: "Bea Baker",
      builder: "false",
    });
    expect(swamp.logs.at(-1)).toBe(
      "Updated Bea Baker <bea@example.com>; builder: false",
    );
  });

  it("says what each change did to the request", async () => {
    const { swamp, run } = setup({ defaultAs: "olive@example.com" });
    await people(run);
    const created = await run("create_request", {
      title: "Stock counts",
      description: "",
    });
    const id = String(swamp.data(created.dataHandles[0].name)!.id);
    await run("submit", { id: "#1" });
    expect(swamp.logs.at(-1)).toBe(
      `Submitted request #1 (${id}): now discussing, revision 2`,
    );
    await run("post_message", { id: "#1", body: "Which stockroom?" });
    expect(swamp.logs.at(-1)).toBe(
      `Posted a message on request #1 (${id}): now discussing, revision 3`,
    );
  });

  it("writes a retried request once when it is numbered in the same run", async () => {
    const { swamp, run } = setup({ defaultAs: "olive@example.com" });
    await people(run);
    const input = {
      title: "Stock counts",
      description: "",
      idempotencyKey: "k",
    };
    const first = await run("create_request", input);
    // As it was before numbering: the next write gives it its number.
    const name = first.dataHandles[0].name;
    swamp.written.findLast((r) => r.name === name)!.attributes.number = null;
    const before = swamp.written.filter((r) => r.name === name).length;
    const again = await run("create_request", input);
    const versions = swamp.written.filter((r) => r.name === name);
    expect(versions.length).toBe(before + 1);
    expect(versions.at(-1)!.attributes).toMatchObject({ number: 1 });
    expect(again.dataHandles).toHaveLength(1);
    expect(again.dataHandles[0]).toMatchObject({
      name,
      version: versions.at(-1)!.version,
    });
  });

  it("adds people, reading builder=false from the command line as false", async () => {
    const { swamp, run } = setup();
    const { dataHandles } = await run("add_person", {
      email: "cal@example.com",
      name: "Cal",
      builder: "false",
    });
    expect(swamp.data(dataHandles[0].name)).toMatchObject({
      email: "cal@example.com",
      isBuilder: false,
    });
  });

  it("logs a request as the defaultAs person, and gives the same one back for the same key", async () => {
    const { swamp, run } = setup({ defaultAs: "olive@example.com" });
    await people(run);
    const input = {
      title: "Stock counts",
      description: "We count every Friday.",
      idempotencyKey: "turn-1",
    };
    const first = await run("create_request", input);
    const again = await run("create_request", input);
    expect(again.dataHandles.map((h) => h.name)).toEqual(
      first.dataHandles.map((h) => h.name),
    );
    const request = swamp.data(first.dataHandles[0].name)!;
    // The workflow's output is read as .id, as it was from the client.
    expect(first.dataHandles[0].name).toBe(`request-${request.id}`);
    expect(request).toMatchObject({
      title: "Stock counts",
      status: "draft",
      version: 1,
      number: 1,
    });
    expect(swamp.logs.at(-2)).toBe(
      `Logged request #1 (${request.id}): Stock counts`,
    );
    expect(swamp.logs.at(-1)).toBe(
      `Already logged as request #1 (${request.id}): Stock counts`,
    );
    // The retry hands back the same request, unchanged.
    const versions = swamp.written.filter((r) => r.specName === "request");
    expect(new Set(versions.map((r) => r.name)).size).toBe(1);
    expect(versions.at(-1)!.attributes).toEqual(versions[0].attributes);
  });

  it("asks the Search behavior about a new request, and logs its hint", async () => {
    const { swamp, run } = setup({ searchRegistry: true, search: "finder" });
    await people(run);
    const calls: string[][] = [];
    const cwds: string[] = [];
    const real = searchCli.exec;
    searchCli.exec = (args, cwd) => {
      calls.push(args);
      cwds.push(cwd);
      return Promise.resolve({
        code: 0,
        stdout: JSON.stringify({
          dataArtifacts: [{
            name: "result",
            attributes: {
              format: "puddleworks.dev/search-result/v1",
              ref: null,
              query: "open issues swamp",
              scope: { collectives: [], registry: true },
              filters: { label: "", contentType: "", licensed: false },
              searchedAt: "2026-12-01T09:00:00.000Z",
              ok: true,
              found: [{
                name: "@webframp/github",
                description: "",
                labels: ["github"],
                fromCollective: false,
                version: "1.0.0",
                facts: null,
                barriers: [],
              }],
              hint: {
                suggestion: "smoosh",
                verdicts: ["recipe-in-pack", "workflow-app"],
                reason:
                  "@webframp/github may do most of it; put a recipe or workflow on top of the one that fits.",
              },
            },
          }],
        }),
        stderr: "",
      });
    };
    try {
      const created = await run("create_request", {
        as: "olive@example.com",
        title: "Open issues",
        description: "",
        phrase: "how many open issues in swamp",
      });
      const request = swamp.data(created.dataHandles[0].name)! as {
        id: string;
        specifications: {
          content: { recipe: { candidateExtensions: string[] } };
        }[];
      };
      expect(calls).toEqual([[
        "behavior",
        "run",
        "finder",
        "find",
        "--input",
        JSON.stringify({
          text: "how many open issues in swamp",
          max: 3,
          barriers: true,
          ref: `capture:${request.id}`,
        }),
        "--literal-inputs",
        "--json",
      ]]);
      // In the repository Capture runs in, where its Search behavior is.
      expect(cwds).toEqual(["/repo"]);
      expect(request.specifications[0].content.recipe.candidateExtensions)
        .toEqual(["@webframp/github"]);
      expect(swamp.logs.at(-1)).toBe(
        'Search for "open issues swamp": smoosh. @webframp/github may do most of it; put a recipe or workflow on top of the one that fits.',
      );
    } finally {
      searchCli.exec = real;
    }
  });

  it("logs whether Search ran and found nothing, isn't set up, or couldn't be asked, as the page does", async () => {
    const { swamp, run } = setup({ searchRegistry: true });
    await people(run);
    const real = searchCli.exec;
    const answered = (ok: boolean) =>
      Promise.resolve({
        code: 0,
        stdout: JSON.stringify({
          dataArtifacts: [{
            name: "result",
            attributes: {
              format: "puddleworks.dev/search-result/v1",
              ref: null,
              query: "stock counts",
              scope: { collectives: [], registry: true },
              filters: { label: "", contentType: "", licensed: false },
              searchedAt: "2026-12-01T09:00:00.000Z",
              ok,
              found: [],
              hint: null,
            },
          }],
        }),
        stderr: "",
      });
    const cases: [string, typeof searchCli.exec, string][] = [
      [
        "ran",
        () => answered(true),
        'Search for "stock counts" found nothing to go on: it failed, isn\'t installed, or there were no words to search for.',
      ],
      [
        "timed out",
        () => Promise.reject(new DOMException("timed out", "TimeoutError")),
        "Search couldn't be asked or couldn't search for \"Stock counts\": it isn't installed, failed, took too long, or there were no words to search for.",
      ],
      [
        "not set up",
        // What swamp answers when no behavior has that name.
        () =>
          Promise.resolve({
            code: 1,
            stdout: "",
            stderr: JSON.stringify({
              error: "Behavior not found: search",
              code: "model_not_found",
            }),
          }),
        "Search isn't set up: there is no search behavior here, so it wasn't asked. Set searchRegistry to false to stop asking.",
      ],
      [
        "said it couldn't",
        () => answered(false),
        "Search couldn't be asked or couldn't search for \"stock counts\": it isn't installed, failed, took too long, or there were no words to search for.",
      ],
    ];
    try {
      for (const [title, exec, logged] of cases) {
        searchCli.exec = exec;
        await run("create_request", {
          as: "olive@example.com",
          title,
          description: "",
          phrase: "Stock counts",
        });
        expect(swamp.logs.at(-1)).toBe(logged);
      }
    } finally {
      searchCli.exec = real;
    }
  });

  it("logs a request for the person who asked, who then owns it and agrees it themselves", async () => {
    const { swamp, run } = setup({ defaultAs: "intake-bot@example.com" });
    await people(run);
    await run("add_person", {
      email: "intake-bot@example.com",
      name: "Intake bot",
    });
    const input = {
      title: "Stock counts",
      description: "We count every Friday.",
      idempotencyKey: "turn-7",
      requester: "olive@example.com",
    };

    // Someone not in the people list is refused, and nothing is logged.
    await expect.rejects(
      run("create_request", { ...input, requester: "nobody@example.com" }),
      expect.objectContaining({
        message: expect.stringContaining(
          "nobody@example.com isn't in Capture's people list",
        ),
      }),
    );
    expect(swamp.written.filter((r) => r.specName === "request")).toEqual([]);

    const first = await run("create_request", input);
    const again = await run("create_request", input);
    expect(again.dataHandles.map((h) => h.name)).toEqual(
      first.dataHandles.map((h) => h.name),
    );
    const logged = swamp.data(first.dataHandles[0].name)! as {
      id: string;
      outcomeOwnerId: string;
      loggedBy: unknown;
      participants: { email: string; role: string }[];
    };
    expect(logged.participants.map((p) => [p.email, p.role])).toEqual([
      ["olive@example.com", "outcome_owner"],
    ]);
    expect(logged.loggedBy).toMatchObject({
      email: "intake-bot@example.com",
      name: "Intake bot",
      sourceRef: "turn-7",
    });

    // The person who asked takes it through to agreement as themselves.
    const olive = { as: "olive@example.com", id: logged.id };
    const bea = { as: "bea@example.com", id: logged.id };
    await run("submit", olive);
    await run("join_request", bea);
    await run("edit_specification", { ...bea, specification: goodSpec });
    await run("propose", bea);
    await run("agree", { ...olive, version: "1" });
    await run("export_outcome_spec", olive);
    expect(swamp.data(`outcome-spec-${logged.id}`)).toMatchObject({
      agreement: { agreedBy: { email: "olive@example.com" } },
    });

    // Without requester the logging account owns it, as before.
    const own = await run("create_request", {
      title: "Another",
      description: "",
      idempotencyKey: "turn-8",
    });
    const bots = swamp.data(own.dataHandles[0].name)! as Record<
      string,
      unknown
    >;
    expect("loggedBy" in bots).toBe(false);
    expect(
      (bots.participants as { email: string; role: string }[]).map((p) => [
        p.email,
        p.role,
      ]),
    ).toEqual([["intake-bot@example.com", "outcome_owner"]]);

    // A request the bot already owns is handed to the person who asked.
    await run("transfer_ownership", {
      id: String(bots.id),
      to: "olive@example.com",
    });
    const handed = swamp.data(`request-${bots.id}`)! as {
      participants: { email: string; role: string }[];
      transitions: { action: string; note: string }[];
    };
    expect(handed.participants.map((p) => [p.email, p.role])).toEqual([
      ["olive@example.com", "outcome_owner"],
      ["intake-bot@example.com", "observer"],
    ]);
    expect(handed.transitions.map((t) => [t.action, t.note])).toEqual([
      [
        "transferOwnership",
        "Outcome owner changed from Intake bot to Olive Owner.",
      ],
    ]);
    await run("submit", { as: "olive@example.com", id: String(bots.id) });
    expect(swamp.data(`request-${bots.id}`)).toMatchObject({
      status: "discussing",
    });
  });

  it("logs a requested phrase into the draft spec's recipe", async () => {
    const { swamp, run } = setup({ defaultAs: "olive@example.com" });
    await people(run);
    const created = await run("create_request", {
      title: "Count list",
      description: "Asked in chat.",
      phrase: "what needs counting this week",
      candidateExtensions: JSON.stringify(["@example/stock"]),
      idempotencyKey: "turn-2",
    });
    const request = swamp.data(created.dataHandles[0].name)!;
    expect(request).toMatchObject({
      requestedPhrase: "what needs counting this week",
      specifications: [{
        version: 1,
        status: "draft",
        content: {
          recipe: {
            examples: [{ phrase: "what needs counting this week", answer: "" }],
            candidateExtensions: ["@example/stock"],
          },
        },
      }],
    });
  });

  it("leaves the requested phrase out when it is blank, as the workflow sends it", async () => {
    const { swamp, run } = setup({ defaultAs: "olive@example.com" });
    await people(run);
    const created = await run("create_request", {
      title: "Stock counts",
      description: "",
      phrase: "",
      candidateExtensions: [],
    });
    const request = swamp.data(created.dataHandles[0].name)!;
    expect("requestedPhrase" in request).toBe(false);
    expect(request.specifications).toEqual([]);
  });

  it("records what each run spent on a request beside it, once per source and ref, without changing the request", async () => {
    const { swamp, run } = setup();
    // Olive is both requester and builder, so a stand-in takes part.
    await run("add_person", {
      email: "olive@example.com",
      name: "Olive Owner",
      builder: "true",
    });
    await run("add_person", {
      email: "bea@example.com",
      name: "Bea Builder",
      builder: "true",
    });
    await run("add_person", {
      email: "builder-agent@example.com",
      name: "Builder agent",
      standIn: "builder",
    });
    await run("create_request", {
      as: "olive@example.com",
      title: "Stock counts",
      description: "We count every Friday.",
    });
    const request = () =>
      swamp.latest().find((r) => r.specName === "request")!.attributes;
    const usage = () => swamp.latest().filter((r) => r.specName === "usage");

    const amp = (output: string) =>
      [
        "# Thread Usage",
        "",
        "Scope: 2026-12-06T09:00:00.000Z to 2026-12-06T09:40:00.000Z (end exclusive).",
        "",
        "Input tokens: 3,883,849 (3,578,707 cache reads)",
        "",
        "## Models",
        "",
        "| Model | Requests | Input | Output | Cost |",
        "| --- | ---: | ---: | ---: | ---: |",
        `| Opus 5.5 | 47 | 3,883,849 | ${output} | $0.00 |`,
      ].join("\n");
    const ampRun = {
      as: "olive@example.com",
      id: "#1",
      source: "amp",
      ref: "T-batch@2026-12-06T09:00:00Z",
      purpose: "worked in the batch thread",
    };
    await run("record_usage", { ...ampRun, ampUsage: amp("17,848") });
    // Measured again with a longer window: it replaces, not adds.
    await run("record_usage", { ...ampRun, ampUsage: amp("20,000") });

    const standInRun = {
      as: "builder-agent@example.com",
      id: "1",
      source: "cli-agent",
      ref: "inv-7",
      purpose: "builder stand-in turn",
      model: "sonnet",
      tokens: '{"input":1200,"output":300,"cacheRead":1000,"cacheWrite":50}',
    };
    // A draft has no discussion, so no stand-in turn to report.
    await expect.rejects(
      run("record_usage", standInRun),
      expect.objectContaining({
        message: expect.stringContaining("no discussion to join"),
      }),
    );
    // A builder can't see Olive's draft, so can't record on it either.
    await expect.rejects(
      run("record_usage", {
        as: "bea@example.com",
        id: "1",
        source: "amp",
        ref: "T-other",
        models: '[{"model":"Opus 5.5","input":1,"output":1}]',
      }),
      expect.objectContaining({
        message: expect.stringContaining("isn't shared with you"),
      }),
    );
    expect(usage()).toHaveLength(1);

    await run("submit", { as: "olive@example.com", id: "1" });
    const before = request();
    // A stand-in reports its own turn, though it isn't on the request yet.
    await run("record_usage", standInRun);

    expect(usage().map((r) => [r.attributes.source, r.version])).toEqual([
      ["amp", 2],
      ["cli-agent", 1],
    ]);
    expect(usage()[0].name).toMatch(
      new RegExp(`^usage-${before.id}-[0-9a-f]{16}$`),
    );
    expect(usage()[0].attributes).toMatchObject({
      requestId: before.id,
      startedAt: "2026-12-06T09:00:00.000Z",
      spentAt: "2026-12-06T09:40:00.000Z",
      models: [{
        model: "Opus 5.5",
        input: 3_883_849,
        output: 20_000,
        cacheRead: 3_578_707,
        cacheWrite: null,
      }],
    });
    expect(swamp.logs.at(-1)).toBe(
      `Recorded 1550 tokens from cli-agent inv-7 on request #1 (${before.id})`,
    );
    // Named as it was, as a stand-in isn't on the request.
    expect(usage()[1].attributes.recordedByName).toBe("Builder agent");
    expect(request()).toEqual(before);

    // Bea can read the submitted request, but Olive's run is Olive's.
    await expect.rejects(
      run("record_usage", {
        ...ampRun,
        as: "bea@example.com",
        ampUsage: amp("1"),
      }),
      expect.objectContaining({
        message: expect.stringContaining("Olive Owner recorded"),
      }),
    );
    expect(usage()[0]).toMatchObject({
      version: 2,
      attributes: { models: [{ output: 20_000 }] },
    });

    // An agent that reports no tokens: Herdr's, whose output has none of
    // them, so the workflows pass null, or a cli-agent provider that names
    // its model but no tokens. Nothing is recorded, and the log says so.
    const written = swamp.written.length;
    for (const [ref, model] of [[null, null], ["inv-8", "grok-4"]]) {
      await run("record_usage", {
        as: "builder-agent@example.com",
        id: "1",
        source: "cli-agent",
        ref,
        purpose: "builder stand-in turn",
        model,
        tokens: null,
        startedAt: null,
      });
      expect(swamp.written.length).toBe(written);
      expect(swamp.logs.at(-1)).toBe(
        `The run reported no tokens, so nothing was recorded on request #1 (${before.id})`,
      );
    }
  });

  it("takes a stand-in's usage only on a request its turn could be on", async () => {
    const { swamp, run } = setup();
    await people(run);
    await run("add_person", {
      email: "builder-agent@example.com",
      name: "Builder agent",
      standIn: "builder",
    });
    await run("create_request", {
      as: "olive@example.com",
      title: "Stock counts",
      description: "",
    });
    await run("submit", { as: "olive@example.com", id: "1" });
    // Olive isn't a builder, so Bea builds and no stand-in takes part.
    await expect.rejects(
      run("record_usage", {
        as: "builder-agent@example.com",
        id: "1",
        source: "cli-agent",
        ref: "inv-9",
        model: "sonnet",
        tokens: '{"input":10,"output":5}',
      }),
      expect.objectContaining({
        message: expect.stringContaining("no stand-in agent joins"),
      }),
    );
    expect(swamp.latest().filter((r) => r.specName === "usage")).toEqual([]);
  });

  it("refuses to act without knowing who for", async () => {
    const { run } = setup();
    await people(run);
    await expect.rejects(
      run("create_request", { title: "Stock counts", description: "" }),
      expect.objectContaining({
        message: expect.stringContaining("defaultAs"),
      }),
    );
  });

  it("takes a request from draft to agreed, writing the outcome spec as it agrees", async () => {
    const { swamp, run } = setup({ appUrl: "http://capture.local:3001" });
    await people(run);
    const created = await run("create_request", {
      as: "olive@example.com",
      title: "Stock counts",
      description: "",
    });
    const id = String(swamp.data(created.dataHandles[0].name)!.id);
    const olive = { as: "olive@example.com", id };
    const bea = { as: "bea@example.com", id };
    await run("submit", olive);
    await run("join_request", bea);
    await run("edit_specification", {
      ...bea,
      specification: JSON.stringify(goodSpec),
    });
    await run("propose", bea);
    // The request's revision isn't the version agree takes: the spec's is.
    expect(swamp.logs.at(-1)).toBe(
      `Proposed request #1 (${id}): now ready_for_agreement, revision 5; spec version 1 is up for agreement`,
    );
    const agreed = await run("agree", { ...olive, version: "1" });
    expect(agreed.dataHandles.map((h) => h.name)).toEqual([
      `request-${id}`,
      `outcome-spec-${id}`,
    ]);
    const request = swamp.data(`request-${id}`)!;
    expect(request).toMatchObject({ status: "agreed", version: 6 });
    const doc = swamp.data(`outcome-spec-${id}`)!;
    expect(doc).toMatchObject({
      format: "puddleworks.dev/outcome-spec/v1",
      request: { url: `http://capture.local:3001/requests/${id}` },
      exportedAt: (request.agreements as { agreedAt: string }[])[0].agreedAt,
    });
    const exported = await run("export_outcome_spec", bea);
    expect(exported.dataHandles.map((h) => h.name)).toEqual([
      `request-${id}`,
      `outcome-spec-${id}`,
    ]);
    expect(swamp.data(`request-${id}`)).toMatchObject({
      status: "agreed",
      version: 7,
    });
    const md = await run("export_outcome_spec", { ...bea, format: "markdown" });
    expect(swamp.data(md.dataHandles[1].name)).toMatchObject({
      requestId: id,
      format: "markdown",
    });
  });

  it("writes the outcome spec to a file for a factory, inside the repository or by full path", async () => {
    const root = await Deno.makeTempDir();
    const repo = `${root}/repo`;
    await Deno.mkdir(`${repo}/handoff`, { recursive: true });
    try {
      const { swamp, run } = setup({}, repo);
      await people(run);
      const created = await run("create_request", {
        as: "olive@example.com",
        title: "Stock counts",
        description: "",
      });
      const id = String(swamp.data(created.dataHandles[0].name)!.id);
      const olive = { as: "olive@example.com", id };
      const bea = { as: "bea@example.com", id };
      await run("submit", olive);
      await run("join_request", bea);
      await run("edit_specification", {
        ...bea,
        specification: JSON.stringify(goodSpec),
      });
      await run("propose", bea);
      await run("agree", { ...olive, version: "1" });
      const agreed = swamp.data(`request-${id}`)!.agreements as {
        specHash: string;
      }[];

      await run("export_outcome_spec", { ...bea, out: "handoff/spec.json" });
      const doc = JSON.parse(
        await Deno.readTextFile(`${repo}/handoff/spec.json`),
      );
      expect(doc.format).toBe("puddleworks.dev/outcome-spec/v1");
      expect(doc.agreement.specHash).toBe(agreed[0].specHash);
      expect(doc).toEqual(swamp.data(`outcome-spec-${id}`));

      await run("export_outcome_spec", {
        ...bea,
        format: "markdown",
        out: `${root}/spec.md`,
      });
      expect(await Deno.readTextFile(`${root}/spec.md`)).toBe(
        swamp.data(`outcome-spec-md-${id}`)!.markdown,
      );

      await expect.rejects(
        run("export_outcome_spec", { ...bea, out: "../outside.json" }),
        expect.objectContaining({
          message: expect.stringContaining("outside the repository"),
        }),
      );
      await expect.rejects(Deno.stat(`${root}/outside.json`));
    } finally {
      await Deno.remove(root, { recursive: true });
    }
  });

  it("takes the app's steps as the person a swamp login is, and no one else", async () => {
    const { swamp, run } = setup({ defaultAs: "bea@example.com" });
    await run("add_person", {
      email: "olive@example.com",
      name: "Olive Owner",
      principal: "user:alice",
    });
    await run("add_person", {
      email: "bea@example.com",
      name: "Bea Builder",
      builder: "true",
      principal: "user:bob",
    });
    // One person each, and never a stand-in.
    await expect.rejects(
      run("update_person", {
        email: "olive@example.com",
        principal: "user:bob",
      }),
      expect.objectContaining({ message: expect.stringContaining("already") }),
    );
    await expect.rejects(
      run("add_person", {
        email: "agent@example.com",
        name: "Agent",
        standIn: "builder",
        principal: "user:agent",
      }),
      expect.objectContaining({ message: expect.stringContaining("stand-in") }),
    );
    const app = (principal: string, input: Record<string, unknown>) =>
      run("app_step", { principal, ...input });
    const who = await app("user:alice", { step: "whoami", nonce: "n1" });
    expect(swamp.data(who.dataHandles[0].name)).toMatchObject({
      principal: "user:alice",
      email: "olive@example.com",
    });
    // Not on the list, not a user, or nobody: refused, whatever defaultAs says.
    for (const principal of ["user:carol", "service:scheduler", "ghost"]) {
      await expect.rejects(
        app(principal, { step: "raise", title: "x", description: "" }),
        expect.objectContaining({
          message: expect.stringContaining("(not_allowed)"),
        }),
      );
    }
    const raised = await app("user:alice", {
      step: "raise",
      title: "Stock counts",
      description: "",
      idempotencyKey: "app-1",
    });
    const id = String(swamp.data(raised.dataHandles.at(-1)!.name)!.id);
    await app("user:alice", { step: "submit", id });
    await app("user:bob", { step: "join", id });
    await app("user:bob", {
      step: "editSpecification",
      id,
      specification: JSON.stringify(goodSpec),
    });
    await app("user:bob", { step: "propose", id });
    // Bob acts as Bea, so he can't agree, and Olive must name the version.
    await expect.rejects(
      app("user:bob", { step: "agree", id, version: 1 }),
      expect.objectContaining({
        message: expect.stringContaining("(not_allowed)"),
      }),
    );
    await expect.rejects(
      app("user:alice", { step: "agree", id }),
      expect.objectContaining({ message: expect.stringContaining("version") }),
    );
    await app("user:alice", { step: "agree", id, version: 1 });
    expect(swamp.data(`request-${id}`)).toMatchObject({ status: "agreed" });
    // From the app, a build result is never a path on this machine.
    await expect.rejects(
      app("user:bob", { step: "recordBuildResult", id, result: "build.json" }),
      expect.objectContaining({
        message: expect.stringContaining("https URL or its JSON"),
      }),
    );
    // Nor JSON for another request.
    await expect.rejects(
      app("user:bob", {
        step: "recordBuildResult",
        id,
        result: JSON.stringify({
          source: { url: "http://127.0.0.1:3002/requests/other" },
        }),
      }),
      expect.objectContaining({
        message: expect.stringContaining("another request"),
      }),
    );
    await expect.rejects(
      app("user:alice", { step: "whoami" }),
      expect.objectContaining({ message: expect.stringContaining("nonce") }),
    );
    // A login taken away no longer acts.
    await run("update_person", { email: "bea@example.com", principal: "" });
    expect(swamp.logs.at(-1)).toBe(
      "Updated Bea Builder <bea@example.com>; builder: true; swamp login: none",
    );
    await expect.rejects(
      app("user:bob", { step: "reply", id, body: "Still me?" }),
      expect.objectContaining({
        message: expect.stringContaining("(not_allowed)"),
      }),
    );
  });

  it("brings in a stand-in after the app's steps as Slack does, and only then", async () => {
    const { swamp, run } = setup(STAND_INS);
    await run("add_person", {
      email: "olive@example.com",
      name: "Olive Owner",
      builder: "true",
      principal: "user:alice",
    });
    for (const role of ["builder", "requester"]) {
      await run("add_person", {
        email: `${role}-agent@example.com`,
        name: `${role} agent`,
        standIn: role,
      });
    }
    const app = (input: Record<string, unknown>) =>
      run("app_step", { principal: "user:alice", ...input });
    const next = async (step: string, id: string) => {
      const out = await run("app_stand_in", {
        principal: "user:alice",
        step,
        id,
      });
      return swamp.data(
        out.dataHandles.find((h) => h.name.startsWith("stand-in-next-"))!.name,
      );
    };
    const raised = await app({
      step: "raise",
      title: "Stock counts",
      description: "",
    });
    const id = String(swamp.data(raised.dataHandles.at(-1)!.name)!.id);
    // A draft has no discussion yet.
    expect(await next("reply", id)).toMatchObject({ due: false });
    await app({ step: "submit", id });
    // Before Agreed Olive is the requester, so the builder agent answers.
    const first = await next("submit", id);
    expect(first).toEqual({
      due: true,
      id,
      agent: "stand-in-agent",
      standInAs: "builder-agent@example.com",
      point: "clarify",
      lock: first!.lock,
      // The default turn: 25 minutes, passed to the agent as its wall timeout.
      turnTimeoutMs: 25 * 60_000,
    });
    expect(String(first!.lock)).toMatch(/^[0-9a-f-]{36}$/);
    // One turn per request at a time: none starts until that one is done.
    expect(await next("reply", id)).toMatchObject({ due: false, lock: "" });
    // Only the turn that holds it frees it.
    await run("app_stand_in_done", { principal: "user:alice", id, lock: "x" });
    expect(await next("reply", id)).toMatchObject({ due: false });
    await run("app_stand_in_done", {
      principal: "user:alice",
      id,
      lock: first!.lock,
    });
    const second = await next("reply", id);
    expect(second).toMatchObject({ due: true, point: "" });
    // A turn whose run died lets go after 30 minutes.
    swamp.written.push({
      ...swamp.written.findLast((r) => r.name === `stand-in-lock-${id}`)!,
      attributes: {
        requestId: id,
        held: true,
        claim: second!.lock,
        since: new Date(Date.now() - 31 * 60_000).toISOString(),
      },
    });
    const third = await next("reply", id);
    expect(third).toMatchObject({ due: true });
    // The lapsed turn, finishing late, doesn't free the one that took over.
    await run("app_stand_in_done", {
      principal: "user:alice",
      id,
      lock: second!.lock,
    });
    expect(await next("reply", id)).toMatchObject({ due: false });
    await run("app_stand_in_done", {
      principal: "user:alice",
      id,
      lock: third!.lock,
    });
    // Steps Slack follows with no turn.
    expect(await next("propose", id)).toMatchObject({ due: false });
    expect(await next("whoami", "")).toMatchObject({ due: false });
    await expect.rejects(
      run("app_stand_in", { principal: "user:carol", step: "reply", id }),
      expect.objectContaining({
        message: expect.stringContaining("(not_allowed)"),
      }),
    );
    // Once another person builds on it, the roles are two people's.
    await run("add_person", {
      email: "bea@example.com",
      name: "Bea Builder",
      builder: "true",
    });
    await run("join_request", { as: "bea@example.com", id });
    expect(await next("reply", id)).toMatchObject({ due: false });
  });

  it("holds a request for the turn's own timeout plus five minutes, set by standInTurnMinutes", async () => {
    const { swamp, run } = setup({ ...STAND_INS, standInTurnMinutes: 50 });
    await run("add_person", {
      email: "olive@example.com",
      name: "Olive Owner",
      builder: "true",
      principal: "user:alice",
    });
    await run("add_person", {
      email: "builder-agent@example.com",
      name: "builder agent",
      standIn: "builder",
    });
    const raised = await run("app_step", {
      principal: "user:alice",
      step: "raise",
      title: "Stock counts",
      description: "",
    });
    const id = String(swamp.data(raised.dataHandles.at(-1)!.name)!.id);
    await run("app_step", { principal: "user:alice", step: "submit", id });
    const next = async () => {
      const out = await run("app_stand_in", {
        principal: "user:alice",
        step: "reply",
        id,
      });
      return swamp.data(
        out.dataHandles.find((h) => h.name.startsWith("stand-in-next-"))!.name,
      )!;
    };
    const before = Date.now();
    const first = await next();
    expect(first).toMatchObject({ due: true, turnTimeoutMs: 50 * 60_000 });
    const lock = swamp.data(`stand-in-lock-${id}`)! as {
      since: string;
      until: string;
    };
    const held = Date.parse(lock.until) - Date.parse(lock.since);
    expect(held).toBe(55 * 60_000);
    expect(Date.parse(lock.since) >= before).toBe(true);
    // A 50-minute turn still running after 40 minutes keeps the request,
    // where the old 30-minute claim would have let a second turn start.
    const claimed = (minutesAgo: number) => {
      const since = Date.now() - minutesAgo * 60_000;
      swamp.written.push({
        ...swamp.written.findLast((r) => r.name === `stand-in-lock-${id}`)!,
        attributes: {
          requestId: id,
          held: true,
          claim: String(first.lock),
          since: new Date(since).toISOString(),
          until: new Date(since + 55 * 60_000).toISOString(),
        },
      });
    };
    claimed(40);
    expect(await next()).toMatchObject({ due: false });
    // Once its own time is up, the claim lapses.
    claimed(56);
    expect(await next()).toMatchObject({ due: true });
  });

  it("brings in no stand-in when no agent is set", async () => {
    const { swamp, run } = setup();
    await run("add_person", {
      email: "olive@example.com",
      name: "Olive Owner",
      builder: "true",
      principal: "user:alice",
    });
    await run("add_person", {
      email: "builder-agent@example.com",
      name: "Builder agent",
      standIn: "builder",
    });
    const raised = await run("app_step", {
      principal: "user:alice",
      step: "raise",
      title: "Stock counts",
      description: "",
    });
    const id = String(swamp.data(raised.dataHandles.at(-1)!.name)!.id);
    await run("app_step", { principal: "user:alice", step: "submit", id });
    const out = await run("app_stand_in", {
      principal: "user:alice",
      step: "submit",
      id,
    });
    expect(swamp.data(out.dataHandles[0].name)).toMatchObject({ due: false });
    // Nor does it note what it has seen, so turning stand-ins on later
    // starts from where each request is then.
    await run("app_stand_in", { principal: "user:alice", step: "catchUp", id });
    expect(swamp.written.some((r) => r.name.startsWith("stand-in-seen-")))
      .toBe(false);
  });

  it("acts on a request named by its number, and writes it under its id", async () => {
    const { swamp, run } = setup({ defaultAs: "olive@example.com" });
    await people(run);
    const created = await run("create_request", {
      title: "Stock counts",
      description: "",
    });
    const id = String(swamp.data(created.dataHandles[0].name)!.id);
    const submitted = await run("submit", { id: "#1" });
    expect(submitted.dataHandles.map((h) => h.name)).toEqual([`request-${id}`]);
    expect(swamp.data(`request-${id}`)).toMatchObject({
      status: "discussing",
    });
    await run("get_request", { id: "1" });
    expect(swamp.data(`view-${id}`)).toMatchObject({ id, number: 1 });
    await run("join_request", { as: "bea@example.com", id: "#1" });
    await run("edit_specification", {
      as: "bea@example.com",
      id: "#1",
      specification: JSON.stringify(goodSpec),
    });
    await run("propose", { as: "bea@example.com", id: "#1" });
    await run("agree", { id: "#1", version: "1" });
    const exported = await run("export_outcome_spec", { id: "#1" });
    expect(exported.dataHandles.map((h) => h.name)).toEqual([
      `request-${id}`,
      `outcome-spec-${id}`,
    ]);
    const md = await run("export_outcome_spec", {
      id: "#1",
      format: "markdown",
    });
    expect(md.dataHandles[1].name).toBe(`outcome-spec-md-${id}`);
    expect(swamp.data(`outcome-spec-md-${id}`)).toMatchObject({
      requestId: id,
    });
  });

  it("reads a request an older Capture saved as exported as agreed", async () => {
    const { swamp, run } = setup({ defaultAs: "olive@example.com" });
    await people(run);
    const created = await run("create_request", {
      title: "Stock counts",
      description: "",
    });
    const id = String(swamp.data(created.dataHandles[0].name)!.id);
    swamp.latest().find((r) => r.name === `request-${id}`)!.attributes
      .status = "exported";
    await run("get_request", { id });
    expect(swamp.data(`view-${id}`)).toMatchObject({ status: "agreed" });
  });

  it("reads one request and lists them as the person asking sees them", async () => {
    const { swamp, run } = setup({ defaultAs: "olive@example.com" });
    await people(run);
    const created = await run("create_request", {
      title: "Stock counts",
      description: "",
    });
    const id = String(swamp.data(created.dataHandles[0].name)!.id);
    await run("get_request", { id });
    expect(swamp.data(`view-${id}`)).toMatchObject({
      id,
      yourRole: "outcome_owner",
      viewer: "olive@example.com",
    });
    // The view's schema names every field get_request writes, so none is
    // dropped by a reader that parses with it (S1).
    const parsed = model.resources.view.schema.parse(
      swamp.data(`view-${id}`),
    ) as Record<string, unknown>;
    for (
      const field of [
        "requestedPhrase",
        "loggedBy",
        "registrySearch",
        "requesters",
      ]
    ) {
      expect(field in parsed).toBe(true);
    }
    await run("list_requests", { max: "10" });
    expect(swamp.data("requests-mine-all")).toMatchObject({
      scope: "mine",
      status: null,
      truncated: false,
    });
    expect((swamp.data("requests-mine-all")!.items as unknown[]).length).toBe(
      1,
    );
  });

  it("counts the requests you are on by stage, writing only its own count (#925)", async () => {
    const { swamp, run } = setup({ defaultAs: "olive@example.com" });
    await people(run);
    await run("create_request", {
      title: "Weekly stock counts",
      description: "",
    });
    await run("create_request", {
      as: "bea@example.com",
      title: "Bea's own rota",
      description: "",
    });
    const before = swamp.written.length;
    await run("count_requests", { stage: "draft" });
    await run("count_requests", {});
    const after = swamp.written.slice(before);
    // Only the two counts are written: no request, list or view.
    expect(after.map((r) => [r.specName, r.name])).toEqual([
      ["requestCount", "request-count-draft"],
      ["requestCount", "request-count-all"],
    ]);
    const one = swamp.data("request-count-draft")!;
    expect(model.resources.requestCount.schema.safeParse(one).success).toBe(
      true,
    );
    expect(one).toMatchObject({
      format: "puddleworks.dev/capture-request-count/v1",
      scope: "mine",
      stage: "draft",
      total: 1,
      stages: [{ stage: "draft", name: "Draft", requests: 1 }],
      nonEmpty: [{ stage: "draft", name: "Draft", requests: 1 }],
    });
    const all = swamp.data("request-count-all")!;
    expect(model.resources.requestCount.schema.safeParse(all).success).toBe(
      true,
    );
    expect(all).toMatchObject({ stage: null, total: 1 });
    expect((all.stages as unknown[]).length).toBe(9);
    // The log names stages and numbers, never a title or an email.
    for (const line of swamp.logs.slice(-2)) {
      expect(/stock|rota|@/i.test(line)).toBe(false);
    }
    expect(swamp.logs.at(-2)).toBe("Counted 1 request in Draft");
    expect(swamp.logs.at(-1)).toBe("Counted 1 request in every stage");
    // A stage that isn't one of Capture's is refused before anything runs.
    expect(
      model.methods.count_requests.arguments.safeParse({ stage: "limbo" })
        .success,
    ).toBe(false);
  });

  it("finds a similar request, adds and removes a requester, and says when nothing changed (#151)", async () => {
    const { swamp, run } = setup({ defaultAs: "bea@example.com" });
    await people(run);
    await run("create_request", {
      as: "olive@example.com",
      title: "Scan git history for leaked secrets",
      description: "",
    });
    await run("find_similar", { text: "Leaked secrets in our git history" });
    const similar = swamp.data("similar-latest")!;
    // What a tool reads is what the resource schema says.
    expect(model.resources.similar.schema.safeParse(similar).success).toBe(
      true,
    );
    expect(similar).toMatchObject({
      searchedBy: "bea@example.com",
      matches: [{ number: 1, askedBy: 1 }],
    });
    const who = { id: "#1", name: "Payments", sourceRef: "harvester:42" };
    await run("add_requester", who);
    expect(swamp.logs.at(-1)).toMatch(/^Added a requester to request #1 /);
    await run("add_requester", who);
    expect(swamp.logs.at(-1)).toMatch(
      /^Already had that requester on request #1 .*revision 2$/,
    );
    await run("get_request", { id: "#1", as: "olive@example.com" });
    const view = swamp.latest().find((r) => r.specName === "view")!.attributes;
    expect((view.requesters as Record<string, unknown>[])[0]).toMatchObject({
      name: "Payments",
      email: null,
      sourceRef: "harvester:42",
      note: "",
    });
    expect((view.requesters as unknown[]).length).toBe(1);
    expect(Object.keys((view.requesters as object[])[0]).sort()).toEqual([
      "addedAt",
      "email",
      "name",
      "note",
      "sourceRef",
    ]);
    await run("find_similar", { text: "Leaked secrets in our git history" });
    expect(swamp.data("similar-latest")).toMatchObject({
      matches: [{ askedBy: 2 }],
    });
    await run("remove_requester", { id: "#1", sourceRef: "harvester:42" });
    expect(swamp.logs.at(-1)).toMatch(/^Removed a requester from request #1 /);
    await run("remove_requester", { id: "#1", sourceRef: "harvester:42" });
    expect(swamp.logs.at(-1)).toMatch(/^Had no such requester on request #1 /);
  });

  it("lets a reviewer ask for changes, and holds agree for open questions", async () => {
    const { swamp, run } = setup({ defaultAs: "olive@example.com" });
    await people(run);
    await run("add_person", { email: "rae@example.com", name: "Rae Reviewer" });
    const created = await run("create_request", {
      title: "Stock counts",
      description: "",
    });
    const id = String(swamp.data(created.dataHandles[0].name)!.id);
    await run("submit", { id });
    await run("join_request", { as: "bea@example.com", id });
    await run("edit_specification", {
      as: "bea@example.com",
      id,
      specification: JSON.stringify(goodSpec),
    });
    await run("propose", { as: "bea@example.com", id });
    await run("invite", { id, email: "rae@example.com", role: "reviewer" });
    await run("post_message", {
      as: "rae@example.com",
      id,
      kind: "question",
      body: "What happens to a count entered twice?",
    });
    await expect.rejects(
      run("agree", { id, version: "1" }),
      expect.objectContaining({
        message: expect.stringContaining("Resolve the open question first."),
      }),
    );
    await run("request_changes", {
      as: "rae@example.com",
      id,
      note: "Say what a second count does",
    });
    expect(swamp.data(`request-${id}`)).toMatchObject({ status: "discussing" });
  });

  it("gives a reviewer the frozen spec to review, and records what they found", async () => {
    const { swamp, run } = setup({ defaultAs: "olive@example.com" });
    await people(run);
    await run("add_person", { email: "rae@example.com", name: "Rae Reviewer" });
    const created = await run("create_request", {
      title: "Stock counts",
      description: "",
    });
    const id = String(swamp.data(created.dataHandles[0].name)!.id);
    const rae = { as: "rae@example.com", id: "#1" };
    await run("submit", { id });
    await run("join_request", { as: "bea@example.com", id });
    await run("edit_specification", {
      as: "bea@example.com",
      id,
      specification: JSON.stringify(goodSpec),
    });
    await run("invite", { id, email: "rae@example.com", role: "reviewer" });
    // Nothing to review until the spec is frozen for agreement.
    await expect.rejects(
      run("review_prompt", rae),
      expect.objectContaining({
        message: expect.stringContaining("ready for agreement"),
      }),
    );
    await run("propose", { as: "bea@example.com", id });
    const prompted = await run("review_prompt", rae);
    // Written under the request's id, for the workflow's next steps.
    expect(prompted.dataHandles.map((h) => h.name)).toEqual([
      `review-prompt-${id}`,
    ]);
    const prompt = swamp.data(`review-prompt-${id}`)!;
    expect(prompt).toMatchObject({ requestId: id, number: 1, version: 1 });
    expect(String(prompt.prompt)).toMatch(/AC1: A count can be entered/);

    // The agent's answer arrives as JSON text or as an object.
    await run("record_review", {
      ...rae,
      version: "1",
      review: JSON.stringify({
        verdict: "minor_revision",
        summary: "One gap.",
        findings: [{ id: "F1", text: "Who enters the count?" }],
      }),
    });
    expect(swamp.logs.at(-1)).toBe(
      `Recorded a review of request #1 (${id}): now ready_for_agreement, revision 7; spec version 1 is up for agreement`,
    );
    const after = swamp.data(`request-${id}`)! as {
      messages: { kind: string; body: string }[];
    };
    expect(after.messages.map((m) => [m.kind, m.body])).toEqual([
      ["question", "F1: Who enters the count?"],
      ["decision", "Review of version 1: minor revision. One gap."],
    ]);
    await expect.rejects(
      run("record_review", {
        as: "bea@example.com",
        id,
        review: { verdict: "ready", findings: [] },
      }),
      expect.objectContaining({
        message: expect.stringContaining("Only a reviewer"),
      }),
    );
    await run("record_review", {
      ...rae,
      review: { verdict: "not_safe", findings: [] },
    });
    expect(swamp.data(`request-${id}`)).toMatchObject({ status: "discussing" });
  });

  it("discusses, invites and removes", async () => {
    const { swamp, run } = setup({ defaultAs: "olive@example.com" });
    await people(run);
    await run("add_person", { email: "cal@example.com", name: "Cal" });
    const created = await run("create_request", {
      title: "Stock counts",
      description: "",
    });
    const id = String(swamp.data(created.dataHandles[0].name)!.id);
    await run("submit", { id });
    await run("invite", { id, email: "cal@example.com", role: "observer" });
    await run("post_message", {
      id,
      kind: "question",
      body: "Which stockroom?",
    });
    const request = swamp.data(`request-${id}`)! as {
      messages: { id: string }[];
    };
    await run("resolve_question", { id, questionId: request.messages[0].id });
    await run("remove_participant", { id, email: "cal@example.com" });
    const after = swamp.data(`request-${id}`)! as {
      participants: unknown[];
      messages: { resolvedAt: unknown }[];
    };
    expect(after.participants).toHaveLength(1);
    expect(after.messages[0].resolvedAt === null).toBe(false);
  });

  it("records build results from a file or inline JSON, building then released", async () => {
    const dir = await Deno.makeTempDir();
    try {
      const swamp = new FakeSwamp();
      const context = swamp.context(
        model.globalArguments.parse({ searchRegistry: false }),
        dir,
      );
      const run = async (
        method: MethodName,
        input: Record<string, unknown> = {},
      ) => {
        const m = model.methods[method];
        // deno-lint-ignore no-explicit-any
        const out = await (m.execute as any)(m.arguments.parse(input), context);
        swamp.checkHandles(out.dataHandles);
        return out as { dataHandles: { name: string }[] };
      };
      await people(run);
      const created = await run("create_request", {
        as: "olive@example.com",
        title: "Stock counts",
        description: "",
      });
      const id = String(swamp.data(created.dataHandles[0].name)!.id);
      const olive = { as: "olive@example.com", id };
      const bea = { as: "bea@example.com", id };
      await run("submit", olive);
      await run("join_request", bea);
      await run("edit_specification", { ...bea, specification: goodSpec });
      await run("propose", bea);
      await run("agree", { ...olive, version: "1" });
      const agreed = swamp.data(`request-${id}`)!;
      const source = {
        url: `http://127.0.0.1:3002/requests/${id}`,
        version: 1,
        specHash: (agreed.agreements as { specHash: string }[])[0].specHash,
      };
      const building = releasingResult({ source, published: undefined });
      await Deno.writeTextFile(
        `${dir}/build-result.json`,
        JSON.stringify(building),
      );
      const first = await run("record_build_result", {
        as: "bea@example.com",
        result: "build-result.json",
      });
      expect(first.dataHandles.map((h) => h.name)).toEqual([`request-${id}`]);
      expect(swamp.data(`request-${id}`)).toMatchObject({ status: "building" });
      expect(swamp.logs.at(-1)).toBe(
        `Recorded a build result for request #1 (${id}): now building, revision 7`,
      );
      await run("record_build_result", {
        as: "bea@example.com",
        result: JSON.stringify(releasingResult({ source })),
      });
      expect(swamp.data(`request-${id}`)).toMatchObject({
        status: "building",
        version: 8,
      });
      // The outcome owner sends the phrase through puddlerouter on their desk.
      await run("record_router_test", {
        ...olive,
        version: "2026.10.23.1",
        results: JSON.stringify([
          { phrase: "what should I order this week", outcome: "answered" },
        ]),
      });
      expect(swamp.data(`request-${id}`)).toMatchObject({
        status: "released",
        version: 9,
      });
      // The same test again changes nothing, but still hands back the request.
      const retest = await run("record_router_test", {
        ...olive,
        version: "2026.10.23.1",
        results: JSON.stringify([
          { phrase: "what should I order this week", outcome: "answered" },
        ]),
      });
      expect(retest.dataHandles.map((h) => h.name)).toEqual([`request-${id}`]);
      // A failing retest says why it isn't released, and bad JSON is refused.
      await run("record_router_test", {
        ...olive,
        version: "2026.10.23.1",
        results: [{
          phrase: "what should I order this week",
          outcome: "not-answered",
          note: "It went to Claude.",
        }],
      });
      expect(swamp.logs.at(-2)).toBe(
        'Not released yet: The example "what should I order this week" wasn\'t answered through puddlerouter: It went to Claude.',
      );
      expect(
        model.methods.record_router_test.arguments.safeParse({
          ...olive,
          version: "2026.10.23.1",
          results: "[{not json",
        }).success,
      ).toBe(false);
      expect(swamp.data(`request-${id}`)).toMatchObject({
        status: "building",
        version: 10,
      });
      // The same result again changes nothing, but still hands back the request.
      const again = await run("record_build_result", {
        as: "bea@example.com",
        result: JSON.stringify(releasingResult({ source })),
      });
      expect(again.dataHandles.map((h) => h.name)).toEqual([`request-${id}`]);
      expect(swamp.data(`request-${id}`)).toMatchObject({ version: 10 });
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  });

  it("releases an app spec, which has no recipe, on the outcome owner's acceptance test", async () => {
    const { swamp, run } = setup();
    await people(run);
    const created = await run("create_request", {
      as: "olive@example.com",
      title: "Stock counts app",
      description: "",
    });
    const id = String(swamp.data(created.dataHandles[0].name)!.id);
    const olive = { as: "olive@example.com", id };
    const bea = { as: "bea@example.com", id };
    await run("submit", olive);
    await run("join_request", bea);
    const { recipe: _, ...noRecipe } = goodSpec;
    await run("edit_specification", {
      ...bea,
      specification: JSON.stringify({ ...noRecipe, kind: "app" }),
    });
    await run("propose", bea);
    await run("agree", { ...olive, version: "1" });
    const spec = swamp.data(`outcome-spec-${id}`) as {
      specification: { kind?: string };
      agreement: { specHash: string };
    };
    expect(spec.specification.kind).toBe("app");
    const { examples: _e, recipe: _r, ...result } = releasingResult({
      source: {
        url: `http://127.0.0.1:3002/requests/${id}`,
        version: 1,
        specHash: spec.agreement.specHash,
      },
    });
    await run("record_build_result", { as: "bea@example.com", result });
    expect(swamp.data(`request-${id}`)).toMatchObject({ status: "building" });
    await run("record_acceptance_test", {
      ...olive,
      version: "2026.10.23.1",
      results: JSON.stringify([
        { criterionId: "AC1", outcome: "passed" },
        { criterionId: "AC2", outcome: "passed" },
      ]),
    });
    expect(swamp.data(`request-${id}`)).toMatchObject({ status: "released" });
  });

  it("uploads an edited outcome-spec file with a reason, proposing the next version to agree", async () => {
    const dir = await Deno.makeTempDir();
    try {
      const swamp = new FakeSwamp();
      const context = swamp.context(
        model.globalArguments.parse({ searchRegistry: false }),
        dir,
      );
      const run = async (
        method: MethodName,
        input: Record<string, unknown> = {},
      ) => {
        const m = model.methods[method];
        // deno-lint-ignore no-explicit-any
        const out = await (m.execute as any)(m.arguments.parse(input), context);
        swamp.checkHandles(out.dataHandles);
        return out as { dataHandles: { name: string }[] };
      };
      await people(run);
      await run("add_person", { email: "cal@example.com", name: "Cal" });
      const created = await run("create_request", {
        as: "olive@example.com",
        title: "Stock counts",
        description: "",
      });
      const id = String(swamp.data(created.dataHandles[0].name)!.id);
      const olive = { as: "olive@example.com", id };
      const bea = { as: "bea@example.com", id };
      await run("submit", olive);
      await run("join_request", bea);
      await run("invite", {
        ...olive,
        email: "cal@example.com",
        role: "observer",
      });
      await run("edit_specification", { ...bea, specification: goodSpec });
      await run("propose", bea);
      await run("agree", { ...olive, version: "1" });
      const v1 = structuredClone(swamp.data(`outcome-spec-${id}`)!) as {
        request: { id: string };
        specification: { version: number; scope: { in: string[] } };
      };
      const edited = structuredClone(v1);
      edited.specification.scope.in.push("Counts from a second stockroom");
      await Deno.writeTextFile(`${dir}/v2.json`, JSON.stringify(edited));
      const reason = "The owner now has a second stockroom.";

      // An observer can't, and a file for another request is refused.
      await expect.rejects(
        run("revise_specification", {
          as: "cal@example.com",
          id,
          reason,
          outcomeSpec: "v2.json",
        }),
        expect.objectContaining({
          message: expect.stringContaining("(not_allowed)"),
        }),
      );
      await expect.rejects(
        run("revise_specification", {
          ...bea,
          reason,
          outcomeSpec: JSON.stringify({
            ...edited,
            request: { ...edited.request, id: "someone-else" },
          }),
        }),
        expect.objectContaining({
          message: expect.stringContaining("for request someone-else"),
        }),
      );
      // A spec that can't be proposed leaves the request as it was.
      const before = swamp.data(`request-${id}`)!;
      await expect.rejects(
        run("revise_specification", {
          ...bea,
          reason,
          basedOnVersion: "1",
          specification: { ...goodSpec, acceptanceCriteria: [] },
        }),
        expect.objectContaining({
          message: expect.stringContaining("isn't ready"),
        }),
      );
      expect(swamp.data(`request-${id}`)).toEqual(before);

      await run("revise_specification", {
        ...bea,
        reason,
        outcomeSpec: "v2.json",
      });
      const proposed = swamp.data(`request-${id}`)! as {
        status: string;
        specifications: {
          version: number;
          status: string;
          changeSummary?: string;
        }[];
      };
      expect(proposed.status).toBe("ready_for_agreement");
      expect(
        proposed.specifications.map((s) => [
          s.version,
          s.status,
          s.changeSummary,
        ]),
      ).toEqual([[1, "agreed", undefined], [2, "proposed", reason]]);

      // The same v1 file again is stale now that version 2 exists.
      await Deno.writeTextFile(`${dir}/v1.json`, JSON.stringify(v1));
      await expect.rejects(
        run("revise_specification", {
          ...bea,
          reason: "Again",
          outcomeSpec: "v1.json",
        }),
        expect.objectContaining({
          message: expect.stringContaining("version 2 is newer"),
        }),
      );

      await run("agree", { ...olive, version: "2" });
      expect(swamp.data(`outcome-spec-${id}`)).toMatchObject({
        specification: {
          version: 2,
          changeSummary: reason,
          scope: {
            in: [...goodSpec.scope.in, "Counts from a second stockroom"],
          },
        },
      });
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  });

  it("records whether a build is new or updates a published extension, from create to export", async () => {
    const { swamp, run } = setup({ defaultAs: "olive@example.com" });
    await people(run);
    // A spec can't say update without naming the extension, or name one for new.
    for (
      const [change, says] of [
        [{ kind: "update" }, "Name the extension it updates"],
        [{ kind: "update", extension: "capture" }, "@puddleworks/<name>"],
        [
          { kind: "update", extension: "@puddleworks/capture/requests" },
          "@puddleworks/<name>",
        ],
        [{ kind: "new", extension: "@puddleworks/capture" }, "leave extension"],
        [{ kind: "replace" }, 'expected one of \\"new\\"|\\"update\\"'],
      ] as const
    ) {
      await expect.rejects(
        run("edit_specification", {
          id: "1",
          specification: { ...goodSpec, change },
        }),
        expect.objectContaining({
          message: expect.stringContaining(says),
        }),
      );
    }
    const created = await run("create_request", {
      title: "Count stock in two rooms",
      description: "",
      change: '{"kind":"update","extension":" @puddleworks/stock-counts "}',
    });
    const id = String(swamp.data(created.dataHandles[0].name)!.id);
    const update = { kind: "update", extension: "@puddleworks/stock-counts" };
    const specs = () =>
      (swamp.data(`request-${id}`)! as {
        specifications: { content: Record<string, unknown> }[];
      }).specifications;
    expect(specs()[0].content.change).toEqual(update);

    // An edit that leaves it out, as Slack's form does, keeps it.
    await run("submit", { id });
    await run("join_request", { as: "bea@example.com", id });
    await run("edit_specification", { id, specification: goodSpec });
    expect(specs()[0].content.change).toEqual(update);
    await run("propose", { id });
    await run("agree", { id, version: "1" });

    // The export carries it, and the agreed hash covers it.
    const exported = swamp.data(`outcome-spec-${id}`)! as {
      specification: Record<string, unknown>;
      agreement: { specHash: string };
    };
    expect(exported.specification.change).toEqual(update);
    const content = SpecificationContentSchema.parse(exported.specification);
    expect(exported.agreement.specHash).toBe(
      await sha256(specHashInput(content)),
    );
    const { change: _, ...without } = content;
    expect(
      exported.agreement.specHash === await sha256(specHashInput(without)),
    ).toBe(false);

    // revise_specification takes a new one, which needs agreeing again.
    await run("revise_specification", {
      as: "bea@example.com",
      id,
      reason: "It is a new extension after all.",
      basedOnVersion: "1",
      specification: { ...goodSpec, change: { kind: "new" } },
    });
    expect(specs().map((s) => s.content.change)).toEqual([
      update,
      { kind: "new" },
    ]);
  });

  it("marks an agreed request building before any result, and only once", async () => {
    const { swamp, run } = setup({ defaultAs: "olive@example.com" });
    await people(run);
    const created = await run("create_request", {
      title: "Stock counts",
      description: "",
    });
    const id = String(swamp.data(created.dataHandles[0].name)!.id);
    await run("submit", { id });
    await run("join_request", { as: "bea@example.com", id });
    await run("edit_specification", { id, specification: goodSpec });
    await run("propose", { id });
    const bea = { as: "bea@example.com", id };
    await expect.rejects(
      run("start_building", bea),
      expect.objectContaining({
        message: expect.stringContaining(
          "Can't start building a request that is ready for agreement; it must be agreed.",
        ),
      }),
    );
    await run("agree", { id, version: "1" });
    // The outcome owner asked for it; a builder does the building.
    await expect.rejects(
      run("start_building", { id }),
      expect.objectContaining({
        message: expect.stringContaining(
          "As the outcome owner you can't start building unless you are a builder in the people list.",
        ),
      }),
    );
    await run("start_building", bea);
    expect(swamp.data(`request-${id}`)).toMatchObject({ status: "building" });
    expect(swamp.logs.at(-1)).toBe(
      `Started building request #1 (${id}): now building, revision 7`,
    );
    await expect.rejects(
      run("start_building", bea),
      expect.objectContaining({
        message: expect.stringContaining(
          "Can't start building a request that is building; it must be agreed.",
        ),
      }),
    );
    // A result for it afterwards keeps it building.
    const agreed = swamp.data(`request-${id}`)!;
    await run("record_build_result", {
      result: releasingResult({
        source: {
          url: `http://127.0.0.1:3002/requests/${id}`,
          version: 1,
          specHash: (agreed.agreements as { specHash: string }[])[0].specHash,
        },
        published: undefined,
      }),
    });
    expect(swamp.data(`request-${id}`)).toMatchObject({ status: "building" });
  });

  it("says why a published build isn't released yet", async () => {
    const { swamp, run } = setup({ defaultAs: "olive@example.com" });
    await people(run);
    const created = await run("create_request", {
      title: "Stock counts",
      description: "",
    });
    const id = String(swamp.data(created.dataHandles[0].name)!.id);
    await run("submit", { id });
    await run("edit_specification", { id, specification: goodSpec });
    await run("propose", { id });
    await run("agree", { id, version: "1" });
    const agreed = swamp.data(`request-${id}`)!;
    await run("record_build_result", {
      result: releasingResult({
        source: {
          url: `http://127.0.0.1:3002/requests/${id}`,
          version: 1,
          specHash: (agreed.agreements as { specHash: string }[])[0].specHash,
        },
        examples: [],
      }),
    });
    expect(swamp.logs.at(-1)).toBe(
      `Not released yet: The example "what should I order this week" wasn't reported. The example "what should I order this week" hasn't been sent through puddlerouter with version 2026.10.23.1.`,
    );
  });

  it("exports a snapshot file, and won't write over one", async () => {
    const dir = await Deno.makeTempDir();
    try {
      const swamp = new FakeSwamp();
      const context = swamp.context(
        model.globalArguments.parse({ searchRegistry: false }),
        dir,
      );
      const add = model.methods.add_person;
      await add.execute(
        add.arguments.parse({ email: "olive@example.com", name: "Olive" }),
        context,
      );
      const m = model.methods.export_snapshot;
      await m.execute(m.arguments.parse({ path: "snapshot.json" }), context);
      const file = `${dir}/snapshot.json`;
      expect(JSON.parse(await Deno.readTextFile(file))).toMatchObject({
        format: "capture-snapshot/v1",
        people: [{ email: "olive@example.com" }],
        requests: [],
      });
      // It holds people's emails, so only its owner can read it.
      expect((await Deno.stat(file)).mode! & 0o777).toBe(0o600);
      expect(swamp.data("export-latest")).toMatchObject({
        path: "snapshot.json",
        people: 1,
        requests: 0,
      });
      await expect.rejects(
        m.execute(m.arguments.parse({ path: "snapshot.json" }), context),
        expect.objectContaining({
          message: expect.stringContaining("already"),
        }),
      );
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  });

  it("imports a snapshot file from the repo once", async () => {
    const dir = await Deno.makeTempDir();
    try {
      await Deno.writeTextFile(
        `${dir}/snapshot.json`,
        JSON.stringify({
          format: "capture-snapshot/v1",
          exportedAt: "2026-10-27T09:00:00.000Z",
          people: [{
            userId: "u-1",
            name: "Olive",
            email: "olive@example.com",
            isBuilder: false,
          }],
          requests: [],
        }),
      );
      const swamp = new FakeSwamp();
      const context = swamp.context(
        model.globalArguments.parse({ searchRegistry: false }),
        dir,
      );
      const m = model.methods.import;
      await m.execute(m.arguments.parse({ path: "snapshot.json" }), context);
      await m.execute(m.arguments.parse({ path: "snapshot.json" }), context);
      expect(swamp.data("person-u-1")).toMatchObject({
        email: "olive@example.com",
      });
      expect(swamp.data("import-latest")).toMatchObject({
        peopleAdded: 0,
        peopleSkipped: 1,
        requestsNumbered: 0,
      });
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  });
});

describe("importing a snapshot file that isn't one", () => {
  // A short synthetic secret: V8's JSON errors quote about ten characters.
  const MARKER = "SK_9f4c2e";
  const good = {
    format: "capture-snapshot/v1",
    exportedAt: "2026-10-27T09:00:00.000Z",
    people: [{
      userId: "u-1",
      name: "Olive",
      email: "olive@example.com",
      isBuilder: false,
    }],
    requests: [],
  };

  async function importing(text: string) {
    const dir = await Deno.makeTempDir();
    try {
      await Deno.writeTextFile(`${dir}/snapshot.json`, text);
      const swamp = new FakeSwamp();
      const context = swamp.context(
        model.globalArguments.parse({ searchRegistry: false }),
        dir,
      );
      const m = model.methods.import;
      let error: Error | undefined;
      try {
        await m.execute(m.arguments.parse({ path: "snapshot.json" }), context);
      } catch (e) {
        error = e as Error;
      }
      return { swamp, error };
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  }

  it("refuses text that isn't JSON, without quoting it, and writes nothing", async () => {
    for (
      const text of [
        `{"format": ${MARKER}}`,
        `["${MARKER}",]`,
        JSON.stringify(good).slice(0, 40),
      ]
    ) {
      const { swamp, error } = await importing(text);
      expect(error?.message).toBe(
        "snapshot.json isn't valid JSON, so nothing was imported. (invalid_input)",
      );
      expect(`${error} ${error?.stack}`.includes(MARKER)).toBe(false);
      expect(swamp.written).toEqual([]);
      expect(swamp.logs).toEqual([]);
    }
  });

  it("refuses JSON that isn't a snapshot before writing anything", async () => {
    for (
      const wrong of [
        null,
        [MARKER],
        { ...good, format: MARKER },
        { ...good, people: [{ userId: MARKER, name: 1 }] },
        // A good person first, so a write before checking would show.
        { ...good, requests: [{ request: { id: MARKER }, version: 0 }] },
      ]
    ) {
      const { swamp, error } = await importing(JSON.stringify(wrong));
      expect(error?.message).toMatch(
        /^That isn't a capture-snapshot\/v1 file: .*\(invalid_input\)$/s,
      );
      expect(error!.message.includes(MARKER)).toBe(false);
      expect(swamp.written).toEqual([]);
    }
  });
});

describe("arguments given as JSON text", () => {
  const review = {
    verdict: "ready",
    findings: [{ id: "F1", text: "Fine." }],
  };
  // Each argument a method takes as itself or as JSON text, with a valid value.
  const cases: [MethodName, string, unknown, Record<string, unknown>][] = [
    ["create_request", "candidateExtensions", ["@swamp/git"], {
      title: "t",
      description: "",
    }],
    ["create_request", "change", { kind: "new" }, {
      title: "t",
      description: "",
    }],
    ["edit_specification", "specification", goodSpec, { id: "1" }],
    ["revise_specification", "specification", goodSpec, {
      id: "1",
      reason: "r",
    }],
    ["record_review", "review", review, { id: "1" }],
  ];
  const parse = (m: MethodName, input: Record<string, unknown>) =>
    model.methods[m].arguments.safeParse(input);

  it("takes the value itself or as JSON text, and the two read the same", () => {
    for (const [m, key, value, rest] of cases) {
      const native = parse(m, { ...rest, [key]: value });
      const text = parse(m, { ...rest, [key]: JSON.stringify(value) });
      expect(native.success).toBe(true);
      expect(text.success).toBe(true);
      // deno-lint-ignore no-explicit-any
      expect((text as any).data[key]).toEqual((native as any).data[key]);
    }
  });

  it("refuses text that isn't JSON as a validation failure, not a crash", () => {
    for (const [m, key, , rest] of cases) {
      const r = parse(m, { ...rest, [key]: "[{not json" });
      expect(r.success).toBe(false);
      expect(r.error!.issues.map((i) => i.path.join("."))).toEqual([key]);
      expect(r.error!.issues[0].message).toBe("isn't valid JSON.");
    }
  });

  it("never repeats the text it refused, so nothing secret in it leaks", async () => {
    // V8's JSON errors quote about ten characters around the fault, so the
    // synthetic secret is short enough to be quoted whole.
    const MARKER = "SK_9f4c2e";
    const { swamp, run } = setup({ defaultAs: "olive@example.com" });
    await people(run);
    for (const [m, key, , rest] of cases) {
      for (const bad of [MARKER, `{"k": ${MARKER}}`, `["${MARKER}",]`]) {
        const r = parse(m, { ...rest, [key]: bad });
        expect(r.success).toBe(false);
        expect(JSON.stringify(r.error).includes(MARKER)).toBe(false);
        expect(r.error!.message.includes(MARKER)).toBe(false);
        let thrown = "";
        try {
          await run(m, { ...rest, [key]: bad });
        } catch (e) {
          thrown = `${e} ${(e as Error).message} ${(e as Error).stack}`;
        }
        expect(thrown.length > 0).toBe(true);
        expect(thrown.includes(MARKER)).toBe(false);
      }
    }
    expect(swamp.logs.join("\n").includes(MARKER)).toBe(false);
    expect(JSON.stringify(swamp.written).includes(MARKER)).toBe(false);
  });

  it("describes the specification argument in exactly these words", () => {
    // Pins the text so wrapping the source literal can't change a character.
    const args = model.methods.edit_specification.arguments as unknown as {
      shape: { specification: { description?: string } };
    };
    expect(args.shape.specification.description).toBe(
      "problemStatement, desiredOutcome, scope {in, out}, constraints, " +
        "assumptions, acceptanceCriteria [{id, text}] and recipe {examples " +
        "[{phrase, answer}], pieces [{name, shape: int, repo or word}], " +
        "whenEmpty, candidateExtensions} and effects {kind: read or write, " +
        "changes: what it changes, needed for write}, change {kind: new, or " +
        "update with extension: the @puddleworks/<name> it updates}, kind: " +
        "recipe (the default) or app, and risk (low, medium or high) with " +
        "complexity (small or large); medium or high risk also needs security " +
        "[..], approvers [..], environment and operationalExpectations [..]. " +
        "As an object or JSON text. An app spec needs no recipe and is released " +
        "on the outcome owner's acceptance test (record_acceptance_test) instead " +
        "of a router test. Leave kind, recipe, effects, change, risk, complexity " +
        "or those four out to keep the ones there; a spec with no effects counts " +
        "as write. A requested phrase must stay a recipe spec's first example.",
    );
  });

  it("refuses JSON of the wrong shape", () => {
    for (const [m, key, , rest] of cases) {
      for (const wrong of ['"just text"', "42", '{"x":1}', "[1,2]"]) {
        expect(parse(m, { ...rest, [key]: wrong }).success).toBe(false);
      }
    }
  });

  it("writes nothing when an argument is refused", async () => {
    const { swamp, run } = setup({ defaultAs: "olive@example.com" });
    await people(run);
    const created = await run("create_request", {
      title: "Stock counts",
      description: "",
      candidateExtensions: '["@swamp/git"]',
    });
    const id = String(swamp.data(created.dataHandles[0].name)!.id);
    for (const [m, key, , rest] of cases) {
      const written = swamp.written.length;
      const logged = swamp.logs.length;
      await expect.rejects(
        run(m, { ...rest, ...("id" in rest && { id }), [key]: "{not json" }),
        expect.objectContaining({
          message: expect.stringContaining("isn't valid JSON."),
        }),
      );
      expect(swamp.written.length).toBe(written);
      expect(swamp.logs.length).toBe(logged);
    }
    expect(swamp.written.filter((r) => r.specName === "request").length)
      .toBe(1);
  });
});

// Olive is both requester and builder, signed in as user:alice, with both
// stand-in agents listed and named, as the Slack app names them. `next` asks
// app_stand_in after a step, records the stand-in's turn when one is due, as
// the stand-in workflow does, unless `answered` is false, as when its agent
// fails, and frees the request again, so each step is judged on its own.
async function soloOwner(globalArgs: Record<string, unknown> = {}) {
  const { swamp, run } = setup({ ...STAND_INS, ...globalArgs });
  await run("add_person", {
    email: "olive@example.com",
    name: "Olive Owner",
    builder: "true",
    principal: "user:alice",
  });
  for (const role of ["builder", "requester"]) {
    await run("add_person", {
      email: `${role}-agent@example.com`,
      name: `${role} agent`,
      standIn: role,
    });
  }
  const app = (input: Record<string, unknown>) =>
    run("app_step", { principal: "user:alice", ...input });
  const raise = async (title: string) => {
    const raised = await app({ step: "raise", title, description: "" });
    const id = String(swamp.data(raised.dataHandles.at(-1)!.name)!.id);
    await app({ step: "submit", id });
    return id;
  };
  const next = async (step: string, id: string, { answered = true } = {}) => {
    const out = await run("app_stand_in", {
      principal: "user:alice",
      step,
      id,
    });
    const found = swamp.data(
      out.dataHandles.find((h) => h.name.startsWith("stand-in-next-"))!.name,
    )!;
    if (found.due && answered) {
      await run("record_stand_in_turn", {
        as: found.standInAs,
        id,
        point: found.point,
        turn: { messages: [{ kind: "comment", body: "Noted." }] },
      });
    }
    if (found.lock) {
      await run("app_stand_in_done", {
        principal: "user:alice",
        id,
        lock: found.lock,
      });
    }
    return found;
  };
  return { swamp, run, app, raise, next };
}

describe("stand-in turns after the Capture app's steps", () => {
  it("brings in the builder agent on duplicates when a submitted request may repeat another", async () => {
    const { raise, next } = await soloOwner();
    const first = await raise("Weekly stock counts report");
    expect(await next("submit", first)).toMatchObject({
      due: true,
      standInAs: "builder-agent@example.com",
      point: "clarify",
    });
    const second = await raise("Stock counts report for the week");
    expect(await next("submit", second)).toMatchObject({
      due: true,
      id: second,
      standInAs: "builder-agent@example.com",
      point: "duplicates",
    });
  });

  it("brings in a stand-in after asking for changes, editing the spec and resolving a question", async () => {
    const { swamp, run, app, raise, next } = await soloOwner();
    const id = await raise("Stock counts");
    const builderTurn = {
      due: true,
      agent: "stand-in-agent",
      standInAs: "builder-agent@example.com",
    };
    await app({
      step: "editSpecification",
      id,
      specification: JSON.stringify(goodSpec),
    });
    expect(await next("editSpecification", id)).toMatchObject({
      ...builderTurn,
      point: "",
    });
    await run("post_message", {
      as: "olive@example.com",
      id,
      kind: "question",
      body: "Which stockroom?",
    });
    const messages = swamp.data(`request-${id}`)!.messages as {
      id: string;
      kind: string;
    }[];
    const questionId = messages.find((m) => m.kind === "question")!.id;
    await app({ step: "resolveQuestion", id, questionId });
    expect(await next("resolveQuestion", id)).toMatchObject({
      ...builderTurn,
      point: "",
    });
    await app({ step: "propose", id });
    await app({ step: "requestChanges", id, note: "Name the stockroom." });
    expect(await next("requestChanges", id)).toMatchObject({
      ...builderTurn,
      point: "proposal",
    });
  });

  it("brings in the requester agent once the spec is agreed", async () => {
    const { swamp, app, raise, next } = await soloOwner();
    const id = await raise("Stock counts");
    await app({
      step: "editSpecification",
      id,
      specification: JSON.stringify(goodSpec),
    });
    await app({ step: "propose", id });
    expect(await next("reply", id)).toMatchObject({
      due: true,
      standInAs: "builder-agent@example.com",
    });
    await app({ step: "agree", id, version: 1 });
    expect(swamp.data(`request-${id}`)).toMatchObject({ status: "agreed" });
    await app({ step: "reply", id, body: "Over to me to build it." });
    expect(await next("reply", id)).toMatchObject({
      due: true,
      agent: "stand-in-agent",
      standInAs: "requester-agent@example.com",
      point: "",
    });
  });

  it("brings in the stand-in Slack names by builderAgentAs and requesterAgentAs, not the first by email", async () => {
    const { run, app, raise, next } = await soloOwner({
      builderAgentAs: "zed-builder@example.com",
      requesterAgentAs: "",
    });
    await run("add_person", {
      email: "zed-builder@example.com",
      name: "Zed builder agent",
      standIn: "builder",
    });
    const id = await raise("Stock counts");
    expect(await next("submit", id)).toMatchObject({
      due: true,
      standInAs: "zed-builder@example.com",
    });
    await app({
      step: "editSpecification",
      id,
      specification: JSON.stringify(goodSpec),
    });
    await app({ step: "propose", id });
    await app({ step: "agree", id, version: 1 });
    // With no requester agent named, Slack brings in no turn for the role.
    expect(await next("reply", id)).toMatchObject({ due: false });
  });

  it("brings in no stand-in when the one named isn't a stand-in for that role", async () => {
    const { raise, next } = await soloOwner({
      builderAgentAs: "requester-agent@example.com",
    });
    const id = await raise("Stock counts");
    expect(await next("submit", id)).toMatchObject({ due: false });
  });

  it("brings in a stand-in once for a revision or a failed router test recorded elsewhere", async () => {
    const { swamp, run, app, raise, next } = await soloOwner();
    const id = await raise("Stock counts");
    await app({
      step: "editSpecification",
      id,
      specification: JSON.stringify(goodSpec),
    });
    await app({ step: "propose", id });
    await app({ step: "agree", id, version: 1 });
    // The app's catch-up step takes no step of its own.
    const caught = await app({ step: "catchUp", id });
    expect(caught.dataHandles).toEqual([]);
    // The first look only notes where the request is, as Slack's first post
    // does: what happened before brings in nothing.
    expect(await next("catchUp", id)).toMatchObject({ due: false });
    expect(await next("catchUp", id)).toMatchObject({ due: false });

    // A failed router test recorded elsewhere, such as from the CLI.
    const olive = { as: "olive@example.com", id };
    const agreed = swamp.data(`request-${id}`)!;
    await run("record_build_result", {
      as: "olive@example.com",
      result: JSON.stringify(releasingResult({
        source: {
          url: `http://127.0.0.1:3002/requests/${id}`,
          version: 1,
          specHash: (agreed.agreements as { specHash: string }[])[0].specHash,
        },
      })),
    });
    await run("record_router_test", {
      ...olive,
      version: "2026.10.23.1",
      results: [{
        phrase: "what should I order this week",
        outcome: "not-answered",
      }],
    });
    expect(await next("catchUp", id)).toMatchObject({
      due: true,
      agent: "stand-in-agent",
      standInAs: "requester-agent@example.com",
      point: "router_test",
    });
    expect(await next("catchUp", id)).toMatchObject({ due: false });

    // A revision recorded elsewhere, such as from Slack.
    await run("revise_specification", {
      ...olive,
      reason: "A second stockroom.",
      basedOnVersion: "1",
      specification: {
        ...goodSpec,
        scope: { ...goodSpec.scope, in: [...goodSpec.scope.in, "Stockroom 2"] },
      },
    });
    expect(swamp.data(`request-${id}`)).toMatchObject({
      status: "ready_for_agreement",
    });
    expect(await next("catchUp", id)).toMatchObject({
      due: true,
      standInAs: "requester-agent@example.com",
      point: "revision",
    });
    expect(await next("catchUp", id)).toMatchObject({ due: false });
  });

  it("forgets how far it followed a request once the request closes", async () => {
    const { swamp, app, raise, next } = await soloOwner();
    const kept = await raise("Supplier invoices");
    const id = await raise("Stock counts");
    for (const r of [kept, id]) await next("catchUp", r);
    expect(swamp.data(`stand-in-seen-${id}`)).toMatchObject({ requestId: id });
    await app({ step: "withdraw", id, reason: "Not needed." });
    expect(swamp.data(`request-${id}`)).toMatchObject({ status: "withdrawn" });
    expect(swamp.data(`stand-in-seen-${id}`)).toBe(undefined);
    // Another request's record stays.
    expect(swamp.data(`stand-in-seen-${kept}`)).toMatchObject({
      requestId: kept,
    });
  });

  it("forgets how far it followed a request while stand-ins are off, so they start fresh", async () => {
    const { swamp, run, app, raise, next } = await soloOwner();
    const id = await raise("Stock counts");
    await app({
      step: "editSpecification",
      id,
      specification: JSON.stringify(goodSpec),
    });
    await app({ step: "propose", id });
    await app({ step: "agree", id, version: 1 });
    expect(await next("catchUp", id)).toMatchObject({ due: false });
    expect(swamp.data(`stand-in-seen-${id}`)).toMatchObject({ requestId: id });

    // Stand-ins off, then a failed router test recorded elsewhere.
    const off = setup({ standInAgent: "" }, undefined, swamp);
    const agreed = swamp.data(`request-${id}`)!;
    await run("record_build_result", {
      as: "olive@example.com",
      result: JSON.stringify(releasingResult({
        source: {
          url: `http://127.0.0.1:3002/requests/${id}`,
          version: 1,
          specHash: (agreed.agreements as { specHash: string }[])[0].specHash,
        },
      })),
    });
    await run("record_router_test", {
      as: "olive@example.com",
      id,
      version: "2026.10.23.1",
      results: [{
        phrase: "what should I order this week",
        outcome: "not-answered",
      }],
    });
    // The app's catch-up finds it moved on; with stand-ins off it only
    // forgets the request, and brings in no one.
    const caught = await off.run("app_stand_in", {
      principal: "user:alice",
      step: "catchUp",
      id,
    });
    expect(swamp.data(`stand-in-seen-${id}`)).toBe(undefined);
    expect(
      swamp.data(
        caught.dataHandles.find((h) => h.name.startsWith("stand-in-next-"))!
          .name,
      ),
    ).toMatchObject({ due: false });

    // Back on, the first look only notes where the request is: what happened
    // while they were off brings in no turn.
    expect(await next("catchUp", id)).toMatchObject({ due: false });
    expect(swamp.data(`stand-in-seen-${id}`)).toMatchObject({
      requestId: id,
      routerTests: 1,
    });
  });

  it("says how to set up a stand-in or a reviewer when one is missing", async () => {
    const { run, raise } = await soloOwner();
    const id = await raise("Stock counts");
    // Someone not in the people list, as with the README's example address.
    await expect.rejects(
      run("stand_in_prompt", { as: "nobody-agent@example.com", id }),
      expect.objectContaining({
        message: expect.stringContaining(
          "add_person with standIn=builder or standIn=requester",
        ),
      }),
    );
    // A person who isn't a stand-in agent.
    await expect.rejects(
      run("stand_in_prompt", { as: "olive@example.com", id }),
      expect.objectContaining({
        message: expect.stringContaining(
          "Olive Owner isn't a stand-in agent. Add one with add_person with standIn=builder or standIn=requester",
        ),
      }),
    );
    // The outcome owner can't review their own request.
    await expect.rejects(
      run("review_prompt", { as: "olive@example.com", id }),
      expect.objectContaining({
        message: expect.stringContaining(
          "invite them with invite and role=reviewer",
        ),
      }),
    );
  });

  it("runs a request's catch-up only for its owner, though others can see it", async () => {
    const { swamp, run, raise } = await soloOwner();
    await run("add_person", {
      email: "bea@example.com",
      name: "Bea Builder",
      builder: "true",
      principal: "user:bea",
    });
    const id = await raise("Stock counts");
    const written = swamp.written.length;
    for (const method of ["app_step", "app_stand_in"] as const) {
      await expect.rejects(
        run(method, { principal: "user:bea", step: "catchUp", id }),
        expect.objectContaining({
          message: expect.stringContaining(
            "Only Olive Owner, the request's owner, runs its catch-up.",
          ),
        }),
      );
    }
    expect(swamp.written.length).toBe(written);
    // Bea can still see it, and app_stand_in still answers after her steps.
    await run("app_stand_in", { principal: "user:bea", step: "reply", id });
  });

  it("brings a catch-up's stand-in in again until its turn is recorded, as when two are due at once", async () => {
    const { swamp, run, app, raise, next } = await soloOwner();
    // An agreed request, first looked at by the app, then a failed router
    // test recorded elsewhere.
    const failedElsewhere = async (title: string) => {
      const id = await raise(title);
      await app({
        step: "editSpecification",
        id,
        specification: JSON.stringify(goodSpec),
      });
      await app({ step: "propose", id });
      await app({ step: "agree", id, version: 1 });
      expect(await next("catchUp", id)).toMatchObject({ due: false });
      const agreed = swamp.data(`request-${id}`)!;
      await run("record_build_result", {
        as: "olive@example.com",
        result: JSON.stringify(releasingResult({
          source: {
            url: `http://127.0.0.1:3002/requests/${id}`,
            version: 1,
            specHash: (agreed.agreements as { specHash: string }[])[0]
              .specHash,
          },
        })),
      });
      await run("record_router_test", {
        as: "olive@example.com",
        id,
        version: "2026.10.23.1",
        results: [{
          phrase: "what should I order this week",
          outcome: "not-answered",
        }],
      });
      return id;
    };
    const first = await failedElsewhere("Stock counts");
    const second = await failedElsewhere("Supplier invoices");
    const routerTestTurn = {
      due: true,
      standInAs: "requester-agent@example.com",
      point: "router_test",
    };
    // The app takes both catch-ups one after the other. The second turn's
    // agent is still busy with the first, so its turn ends unrecorded.
    expect(await next("catchUp", first)).toMatchObject(routerTestTurn);
    expect(await next("catchUp", second, { answered: false })).toMatchObject(
      routerTestTurn,
    );
    expect(await next("catchUp", first)).toMatchObject({ due: false });
    // A later catch-up brings the second request's stand-in in again, and
    // once its turn is recorded, not after that.
    expect(await next("catchUp", second)).toMatchObject({
      ...routerTestTurn,
      id: second,
    });
    expect(await next("catchUp", second)).toMatchObject({ due: false });
  });

  it("brings in no stand-in on instances whose settings predate standInAgent", () => {
    const old = { appUrl: "http://127.0.0.1:3002", defaultAs: "a@example.com" };
    const upgraded = model.upgrades.at(-1)!.upgradeAttributes(old);
    expect(model.globalArguments.parse(upgraded)).toEqual({
      ...old,
      standInAgent: "",
      standInTurnMinutes: 25,
      builderAgentAs: "",
      requesterAgentAs: "",
      searchRegistry: true,
      search: "search",
      // An existing desk's new requests stay recipes (#131).
      newSpecKind: "recipe",
      // Quick Agree agrees nothing until the owner turns it on.
      quickAgreeMaxRisk: "off",
      quickAgreePerWeek: 100,
      quickAgreePauseAt: 50,
    });
  });

  it("gives a stand-in's turn 25 minutes unless set, and at most 55", () => {
    const parse = (v: unknown) =>
      model.globalArguments.safeParse({ standInTurnMinutes: v });
    expect(model.globalArguments.parse({}).standInTurnMinutes).toBe(25);
    expect(parse(55).success).toBe(true);
    for (const wrong of [0, 56, 2.5]) expect(parse(wrong).success).toBe(false);
  });

  it("drops the search filters, which are Search's settings now, and keeps the rest", () => {
    const old = {
      appUrl: "http://127.0.0.1:3002",
      searchRegistry: false,
      searchLabel: "github",
      searchContentType: "workflows",
      searchLicensed: true,
      standInAgent: "agent",
    };
    const upgrade = model.upgrades.find((u) => u.toVersion === "2026.12.01.1")!;
    expect(upgrade.upgradeAttributes(old)).toEqual({
      appUrl: "http://127.0.0.1:3002",
      searchRegistry: false,
      standInAgent: "agent",
    });
  });
});
