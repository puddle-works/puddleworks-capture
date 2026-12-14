import { describe, expect, it } from "./test_bdd.ts";
import {
  agree,
  allowedActions,
  currentBuild,
  editSpecification,
  propose,
  recordAcceptanceTest,
  recordBuildResult,
  recordDelivery,
  recordRouterTest,
  releaseProblems,
  type Request,
  revise,
  specHashInput,
  type SpecificationContent,
  specificationProblems,
  startBuilding,
  toMarkdown,
  toOutcomeSpecV1,
} from "./index.ts";
import {
  agreedRequest,
  builder,
  discussingRequest,
  goodSpec,
  owner,
  releasingResult,
  routerTested,
  T2,
} from "./test_fixtures.ts";

const T3 = "2026-10-23T13:00:00.000Z";
const PUBLISHED = "2026.10.23.1";

/** goodSpec as an app: no recipe, released on the owner's acceptance test. */
const { recipe: _, ...noRecipe } = goodSpec;
const appSpec: SpecificationContent = { ...noRecipe, kind: "app" };

function agreedApp(
  content: SpecificationContent = appSpec,
  requestedPhrase?: string,
): Request {
  let r: Request = {
    ...discussingRequest(),
    ...(requestedPhrase !== undefined && { requestedPhrase }),
  };
  r = editSpecification(r, builder, content, [], T2);
  r = propose(r, builder, T2);
  return agree(r, owner, { version: 1, specHash: "hash-v1" }, T2);
}

/** A published build of the app, with no examples or recipe to report. */
function builtApp(request = agreedApp()): Request {
  const { examples: _e, recipe: _r, ...result } = releasingResult();
  return recordBuildResult(request, builder, result, T3);
}

const tried = (
  request: Request,
  outcomes: Record<string, "passed" | "failed">,
  version = PUBLISHED,
) =>
  recordAcceptanceTest(request, owner, {
    version,
    results: Object.entries(outcomes).map(([criterionId, outcome]) => ({
      criterionId,
      outcome,
      ...(outcome === "failed" && { note: "Took three minutes" }),
    })),
  }, T3);

describe("a spec's kind", () => {
  it("lets an app spec be proposed with no recipe, while a recipe spec still needs one", () => {
    expect(specificationProblems(appSpec)).toEqual([]);
    expect(specificationProblems(noRecipe)).toEqual([
      "The recipe has no examples: give at least one phrase it must answer, and what the answer shows.",
    ]);
    expect(specificationProblems({ ...noRecipe, kind: "recipe" })).toEqual(
      specificationProblems(noRecipe),
    );
  });

  it("doesn't hold an app spec to a requested phrase, which only a recipe answers", () => {
    const phrase = "what should I order this week";
    expect(specificationProblems(appSpec, phrase)).toEqual([]);
    expect(agreedApp(appSpec, phrase).status).toBe("agreed");
  });

  it("keeps the kind when an edit leaves it out", () => {
    let r = editSpecification(discussingRequest(), builder, appSpec, [], T2);
    r = editSpecification(r, builder, noRecipe, [], T2);
    expect(r.specifications[0].content.kind).toBe("app");
  });

  it("leaves a spec without one hashing and exporting as it did before", () => {
    const agreed = agreedRequest();
    expect("kind" in agreed.specifications[0].content).toBe(false);
    expect(specHashInput(agreed.specifications[0].content)).toBe(
      specHashInput(goodSpec),
    );
    const doc = toOutcomeSpecV1(agreed, T3, "http://x/requests/r-1");
    expect(doc.format).toBe("puddleworks.dev/outcome-spec/v1");
    expect("kind" in doc.specification).toBe(false);
    expect(toMarkdown(doc)).toContain("## Recipe");
  });

  it("is part of what is agreed: an app spec hashes differently and exports its kind", () => {
    expect(specHashInput(appSpec) === specHashInput(noRecipe)).toBe(false);
    const doc = toOutcomeSpecV1(agreedApp(), T3, "http://x/requests/r-1");
    expect(doc.specification.kind).toBe("app");
    expect(toMarkdown(doc)).toContain(
      "## Kind\n\nGeneral requirements (kind app), not a recipe",
    );
    expect(toMarkdown(doc)).not.toContain("An app");
    expect(toMarkdown(doc)).not.toContain("## Recipe");
  });
});

describe("releasing an app spec", () => {
  const problems = (r: Request) => releaseProblems(r, currentBuild(r)!);

  it("can be started with no recipe, as its acceptance criteria are what release it", () => {
    expect(startBuilding(agreedApp(), builder, T3).status).toBe("building");
  });

  it("waits for the outcome owner's acceptance test, not a router test or recipe", () => {
    const r = builtApp();
    expect(r.status).toBe("building");
    expect(problems(r)).toEqual([
      `The outcome owner hasn't recorded an acceptance test of version ${PUBLISHED}.`,
    ]);
    expect(allowedActions(r, owner)).toContain("recordAcceptanceTest");
    expect(allowedActions(r, owner)).not.toContain("recordRouterTest");
    expect(() =>
      recordRouterTest(r, owner, {
        version: PUBLISHED,
        results: [{ phrase: "anything", outcome: "answered" }],
      }, T3)
    ).toThrowError(expect.objectContaining({ code: "invalid_state" }));
  });

  it("is released once every agreed criterion passed with the published version", () => {
    const r = tried(builtApp(), { AC1: "passed", AC2: "passed" });
    expect(r.status).toBe("released");
    expect(r.transitions.at(-1)).toMatchObject({
      action: "release",
      by: owner.userId,
    });
  });

  it("stays building when a criterion failed or wasn't tried, naming it", () => {
    expect(problems(tried(builtApp(), { AC1: "passed", AC2: "failed" })))
      .toEqual(["Acceptance criterion AC2 failed: Took three minutes"]);
    expect(problems(tried(builtApp(), { AC2: "passed" }))).toEqual([
      `Acceptance criterion AC1 wasn't tried with version ${PUBLISHED}.`,
    ]);
  });

  it("lets a failing retest take it back to building", () => {
    const released = tried(builtApp(), { AC1: "passed", AC2: "passed" });
    const retested = tried(released, { AC1: "passed", AC2: "failed" });
    expect(retested.status).toBe("building");
  });

  it("isn't released before it is published", () => {
    const { published: _p, examples: _e, recipe: _r, ...draft } =
      releasingResult();
    const r = recordBuildResult(agreedApp(), builder, draft, T3);
    expect(problems(r)).toEqual(["It isn't published yet."]);
    expect(() => tried(r, { AC1: "passed", AC2: "passed" })).toThrowError(
      expect.objectContaining({ code: "invalid_state" }),
    );
  });

  it("refuses a test by anyone but the outcome owner, of another version, or of a criterion not agreed", () => {
    const r = builtApp();
    const test = {
      version: PUBLISHED,
      results: [{ criterionId: "AC1", outcome: "passed" as const }],
    };
    expect(() => recordAcceptanceTest(r, builder, test, T3)).toThrowError(
      expect.objectContaining({ code: "not_allowed" }),
    );
    expect(() => tried(r, { AC1: "passed" }, "2026.10.24.1")).toThrowError(
      expect.objectContaining({ code: "invalid_input" }),
    );
    expect(() => tried(r, { AC9: "passed" })).toThrowError(
      expect.objectContaining({ code: "invalid_input" }),
    );
  });

  it("refuses an acceptance test of a recipe spec, which keeps its router test", () => {
    const r = recordBuildResult(
      agreedRequest(),
      builder,
      releasingResult(),
      T3,
    );
    expect(() => tried(r, { AC1: "passed", AC2: "passed" })).toThrowError(
      expect.objectContaining({ code: "invalid_state" }),
    );
    expect(routerTested(r).status).toBe("released");
  });

  // The 2026.12.12.1 re-review (#138): a build result is held to the same
  // used-label rule as a delivery, so the owner's test of one version label
  // can't release something else recorded under it.
  it("refuses a build result under a version the owner already passed for a delivery", () => {
    const delivered = recordDelivery(agreedApp(), builder, {
      version: PUBLISHED,
      link: "https://example.com/changes/42",
    }, T3);
    const released = tried(delivered, { AC1: "passed", AC2: "passed" });
    expect(released.status).toBe("released");
    const { examples: _e, recipe: _r, ...result } = releasingResult({
      builtAt: "2026-10-23T14:00:00.000Z",
    });
    expect(() => recordBuildResult(released, builder, result, T3))
      .toThrowError(
        expect.objectContaining({
          code: "invalid_input",
          message: expect.stringContaining(PUBLISHED),
        }),
      );
  });

  it("refuses a different build result under a version already tested, and a revision's build under the version before", () => {
    const released = tried(builtApp(), { AC1: "passed", AC2: "passed" });
    const { examples: _e, recipe: _r, ...result } = releasingResult({
      pullRequest: "https://github.com/example/stock-counts/pull/2",
      builtAt: "2026-10-23T14:00:00.000Z",
    });
    expect(() => recordBuildResult(released, builder, result, T3))
      .toThrowError(expect.objectContaining({ code: "invalid_input" }));
    // The identical result again is still a harmless retry.
    expect(builtApp(released)).toBe(released);

    let r = revise(released, builder, T3);
    r = propose(r, builder, T3);
    r = agree(r, owner, { version: 2, specHash: "hash-v2" }, T3);
    const { examples: _e2, recipe: _r2, ...v2 } = releasingResult({
      source: { ...releasingResult().source!, version: 2, specHash: "hash-v2" },
      builtAt: "2026-10-23T14:00:00.000Z",
    });
    expect(() => recordBuildResult(r, builder, v2, T3)).toThrowError(
      expect.objectContaining({ code: "invalid_input" }),
    );
    const fresh = recordBuildResult(r, builder, {
      ...v2,
      published: { version: "2026.10.24.1", visibility: "public" },
    }, T3);
    expect(fresh.status).toBe("building");
  });
});

describe("a delivery recorded by hand, with no factory (#132)", () => {
  const DELIVERED = "login fix, 12 Dec";
  const delivered = (request = agreedApp(), version = DELIVERED) =>
    recordDelivery(request, builder, {
      version,
      link: "https://example.com/changes/42",
      note: "Deployed to the shop tablets",
    }, T3);

  it("moves an agreed general spec to building, and the owner's acceptance test of that version releases it", () => {
    const r = delivered();
    expect(r.status).toBe("building");
    expect(r.transitions.at(-1)).toMatchObject({
      action: "build",
      by: builder.userId,
    });
    expect(releaseProblems(r, currentBuild(r)!)).toEqual([
      `The outcome owner hasn't recorded an acceptance test of version ${DELIVERED}.`,
    ]);
    expect(allowedActions(r, owner)).toContain("recordAcceptanceTest");
    const released = tried(r, { AC1: "passed", AC2: "passed" }, DELIVERED);
    expect(released.status).toBe("released");
    expect(currentBuild(released)?.result).toMatchObject({
      published: { version: DELIVERED },
      link: "https://example.com/changes/42",
      note: "Deployed to the shop tablets",
    });
  });

  it("is offered to builders on an agreed general spec, and not on a recipe spec", () => {
    expect(allowedActions(agreedApp(), builder)).toContain("recordDelivery");
    expect(allowedActions(agreedApp(), owner)).not.toContain("recordDelivery");
    expect(allowedActions(agreedRequest(), builder)).not.toContain(
      "recordDelivery",
    );
  });

  it("refuses a recipe spec, the outcome owner, and a request not yet agreed", () => {
    expect(() => delivered(agreedRequest())).toThrowError(
      expect.objectContaining({
        code: "invalid_state",
        message: expect.stringContaining("record_build_result"),
      }),
    );
    expect(() => recordDelivery(agreedApp(), owner, { version: DELIVERED }, T3))
      .toThrowError(expect.objectContaining({ code: "not_allowed" }));
    expect(() => delivered(discussingRequest())).toThrowError(
      expect.objectContaining({ code: "invalid_state" }),
    );
  });

  it("changes nothing when recorded twice, and a newer version takes a released request back to building", () => {
    const once = delivered();
    expect(delivered(once)).toBe(once);
    const released = tried(once, { AC1: "passed", AC2: "passed" }, DELIVERED);
    const again = recordDelivery(released, builder, { version: "second" }, T3);
    expect(again.status).toBe("building");
    expect(() => tried(again, { AC1: "passed" }, DELIVERED)).toThrowError(
      expect.objectContaining({ code: "invalid_input" }),
    );
  });

  // The 2026.12.12.1 review (#138): an acceptance test counts for a version
  // label, so a label already used must not stand for something else.
  it("refuses a different delivery under a label the owner already passed", () => {
    const released = tried(
      delivered(),
      { AC1: "passed", AC2: "passed" },
      DELIVERED,
    );
    expect(() =>
      recordDelivery(released, builder, {
        version: DELIVERED,
        link: "https://example.com/changes/43",
      }, T3)
    ).toThrowError(
      expect.objectContaining({
        code: "invalid_input",
        message: expect.stringContaining(DELIVERED),
      }),
    );
    // The same delivery again is still a harmless retry.
    expect(delivered(released)).toBe(released);
  });

  it("refuses a revision's delivery under the label tested for the version before", () => {
    const released = tried(
      delivered(),
      { AC1: "passed", AC2: "passed" },
      DELIVERED,
    );
    let r = revise(released, builder, T3);
    r = propose(r, builder, T3);
    r = agree(r, owner, { version: 2, specHash: "hash-v2" }, T3);
    expect(() => delivered(r)).toThrowError(
      expect.objectContaining({ code: "invalid_input" }),
    );
    const fresh = delivered(r, "login fix, 13 Dec");
    expect(fresh.status).toBe("building");
  });
});
