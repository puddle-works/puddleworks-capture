import { describe, expect, it } from "./test_bdd.ts";
import {
  agree,
  allowedActions,
  type BuildResult,
  currentBuild,
  editSpecification,
  exampleChecks,
  parseBuildResult,
  propose,
  recordBuildResult,
  recordExport,
  recordRouterTest,
  registryUrl,
  releaseProblems,
  type Request,
  revise,
  type SpecificationContent,
  startBuilding,
  upgradeRequest,
  withdraw,
} from "./index.ts";
import {
  agreedRequest,
  builder,
  buildResult,
  discussingRequest,
  goodSpec,
  owner,
  releasingResult,
  reviewer,
  routedExample,
  routerTested,
  T2,
} from "./test_fixtures.ts";

const T3 = "2026-10-23T13:00:00.000Z";

/** goodSpec with a second example, so one can pass and one fail. */
const twoExamples: SpecificationContent = {
  ...goodSpec,
  recipe: {
    ...goodSpec.recipe!,
    examples: [
      ...goodSpec.recipe!.examples,
      {
        phrase: "what should I order next week",
        answer: "The same, a week on.",
      },
    ],
  },
};

function agreedWith(
  content: SpecificationContent = twoExamples,
  requestedPhrase?: string,
): Request {
  let r = {
    ...discussingRequest(),
    ...(requestedPhrase !== undefined && { requestedPhrase }),
  };
  r = editSpecification(r, builder, content, [], T2);
  r = propose(r, builder, T2);
  return agree(r, owner, { version: 1, specHash: "hash-v1" }, T2);
}

/** An agreed request saved before recipes; it can't be proposed so any more. */
function agreedBeforeRecipes(): Request {
  const agreed = agreedRequest();
  return {
    ...agreed,
    specifications: agreed.specifications.map((s) => {
      const { recipe: _, ...noRecipe } = s.content;
      return { ...s, content: noRecipe };
    }),
  };
}

/** Two published recipes, each answering one of twoExamples' phrases. */
const twoRecipes = [
  {
    id: "agent-exchange-pick-up",
    phrases: ["what should I order this week"],
    empty: "Nothing needs ordering.",
  },
  {
    id: "agent-exchange-hand",
    phrases: ["what should I order next week"],
    empty: "Nothing needs ordering.",
  },
];

/**
 * releasingResult for twoExamples, publishing twoRecipes in place of one
 * recipe.
 */
function severalRecipes(
  recipes: typeof twoRecipes = twoRecipes,
): BuildResult {
  const { recipe: _, ...rest } = releasingResult();
  return {
    ...rest,
    examples: twoRecipes.flatMap((r) =>
      r.phrases.map((phrase) => ({ phrase, passed: true }))
    ),
    recipes,
  };
}

describe("reading a build result", () => {
  it("reads one as the Factory writes it, ignoring fields Capture doesn't know", () => {
    const parsed = parseBuildResult({ ...releasingResult(), extra: true });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect("extra" in parsed.result).toBe(false);
  });

  it("trims the published version, as an acceptance test's label is trimmed (#145)", () => {
    const parsed = parseBuildResult(
      releasingResult({
        published: { version: " 2026.10.23.1 ", visibility: "public" },
      }),
    );
    expect(parsed.ok && parsed.result.published?.version).toBe("2026.10.23.1");
    expect(
      parseBuildResult(
        releasingResult({ published: { version: "  ", visibility: "public" } }),
      ).ok,
    ).toBe(false);
  });

  it("says in plain words what is wrong with one that isn't", () => {
    expect(
      parseBuildResult({ ...buildResult(), apiVersion: "x" }),
    ).toEqual({
      ok: false,
      problems: [
        'apiVersion must be "puddleworks.dev/build-result/v1" or "puddleworks.dev/build-result/v2".',
      ],
    });
  });

  it("reads a v1 with the builder's router evidence, and a v2 with the published recipe", () => {
    const v1 = parseBuildResult(
      buildResult({
        examples: [routedExample("what should I order this week")],
      }),
    );
    expect(v1.ok && v1.result.examples?.[0]).toMatchObject({
      recipeId: "stock-counts",
    });
    const v2 = parseBuildResult({
      ...releasingResult(),
      examples: [routedExample("what should I order this week")],
    });
    expect(v2.ok && v2.result.examples?.[0]).toEqual({
      phrase: "what should I order this week",
      passed: true,
    });
    expect(v2.ok && "recipe" in v2.result && v2.result.recipe?.id).toBe(
      "stock-counts",
    );
  });

  it("reads a v2 with several published recipes, each with its own id", () => {
    const parsed = parseBuildResult(severalRecipes());
    expect(parsed.ok && "recipes" in parsed.result && parsed.result.recipes)
      .toEqual(twoRecipes);
  });

  it("refuses recipes with recipe, a list of one, more than 20, or an id twice", () => {
    const refused = (overrides: Record<string, unknown>) =>
      parseBuildResult({ ...severalRecipes(), ...overrides });
    expect(refused({ recipe: twoRecipes[0] })).toEqual({
      ok: false,
      problems: [
        "recipes: give recipe for one published recipe or recipes for several, not both.",
      ],
    });
    expect(refused({ recipes: [twoRecipes[0]] }).ok).toBe(false);
    expect(
      refused({
        recipes: Array.from({ length: 21 }, (_, i) => ({
          ...twoRecipes[0],
          id: `r-${i}`,
        })),
      }).ok,
    ).toBe(false);
    expect(refused({ recipes: [twoRecipes[0], twoRecipes[0]] })).toEqual({
      ok: false,
      problems: [
        'recipes: the recipe id "agent-exchange-pick-up" is listed more than once.',
      ],
    });
    // Each repeated id once, however often it repeats.
    expect(
      refused({
        recipes: [
          twoRecipes[0],
          twoRecipes[1],
          twoRecipes[0],
          twoRecipes[0],
          twoRecipes[1],
        ],
      }),
    ).toEqual({
      ok: false,
      problems: [
        'recipes: the recipe id "agent-exchange-pick-up" is listed more than once.',
        'recipes: the recipe id "agent-exchange-hand" is listed more than once.',
      ],
    });
  });

  // The contract takes nested registry names, as the writer's copy does.
  it("reads an extension and entry point with nested names, and refuses an empty part", () => {
    const nested = {
      extension: "@swamp/aws/ec2",
      entryPointRef: "@acme/aws/ec2-amis",
    };
    for (const result of [buildResult(nested), releasingResult(nested)]) {
      const parsed = parseBuildResult(result);
      expect(parsed.ok ? [] : parsed.problems).toEqual([]);
    }
    expect(registryUrl("@swamp/aws/ec2")).toBe(
      "https://swamp-club.com/extensions/@swamp/aws/ec2",
    );
    for (const name of ["@swamp", "@swamp/", "@swamp/aws/", "@swamp//ec2"]) {
      const parsed = parseBuildResult(
        releasingResult({ extension: name, entryPointRef: name }),
      );
      const problems = parsed.ok ? [] : parsed.problems.join(" ");
      expect(parsed.ok).toBe(false);
      expect(String(problems)).toContain("extension");
      expect(String(problems)).toContain("entryPointRef");
    }
  });

  it("takes only https links, since the page links to them", () => {
    const parsed = parseBuildResult(
      buildResult({ pullRequest: "javascript:alert(1)" }),
    );
    expect(parsed.ok).toBe(false);
  });
});

describe("recording a build result", () => {
  it("moves an agreed request to building, and keeps the result", () => {
    const r = recordBuildResult(agreedRequest(), builder, buildResult(), T3);
    expect(r.status).toBe("building");
    expect(r.transitions.at(-1)).toMatchObject({
      from: "agreed",
      to: "building",
      action: "build",
      by: builder.userId,
      at: T3,
    });
    expect(r.buildResults).toEqual([{
      specVersion: 1,
      recordedBy: builder.userId,
      recordedAt: T3,
      result: buildResult(),
    }]);
  });

  it("goes agreed → building → released as the results and the router test come in", () => {
    let r = recordBuildResult(agreedRequest(), builder, buildResult(), T3);
    r = recordBuildResult(r, builder, releasingResult(), T3);
    expect(r.status).toBe("building");
    r = routerTested(r);
    expect(r.status).toBe("released");
    expect(
      r.transitions.map((t) => `${t.from}->${t.to}:${t.action}:${t.by}`)
        .slice(-2),
    ).toEqual([
      `agreed->building:build:${builder.userId}`,
      `building->released:release:${owner.userId}`,
    ]);
    expect(r.buildResults).toHaveLength(2);
  });

  it("releases a newer build of the same published version the owner already tested", () => {
    let r = routerTested(
      recordBuildResult(agreedRequest(), builder, releasingResult(), T3),
    );
    r = recordBuildResult(
      r,
      builder,
      releasingResult({ builtAt: "2026-10-24T09:00:00.000Z" }),
      T3,
    );
    expect(r.status).toBe("released");
  });

  it("stays building while results come in, with no new transition", () => {
    let r = recordBuildResult(agreedRequest(), builder, buildResult(), T3);
    r = recordBuildResult(
      r,
      builder,
      buildResult({
        pullRequest: "https://github.com/example/stock-counts/pull/1",
        builtAt: "2026-10-23T11:00:00.000Z",
      }),
      T3,
    );
    expect(r.status).toBe("building");
    expect(r.transitions.filter((t) => t.action === "build")).toHaveLength(1);
    expect(r.updatedAt).toBe(T3);
  });

  it("lets the latest result win, by when it was built", () => {
    let r = routerTested(
      recordBuildResult(agreedRequest(), builder, releasingResult(), T3),
    );
    // Written before the release, but recorded after it.
    r = recordBuildResult(r, builder, buildResult(), T3);
    expect(r.status).toBe("released");
    expect(currentBuild(r)?.result.published?.version).toBe("2026.10.23.1");
    // A newer build that isn't released yet takes it back to building.
    r = recordBuildResult(
      r,
      builder,
      buildResult({ builtAt: "2026-10-24T09:00:00.000Z" }),
      T3,
    );
    expect(r.status).toBe("building");
    expect(r.transitions.at(-1)).toMatchObject({
      from: "released",
      to: "building",
    });
  });

  it("changes nothing when the same result is recorded again", () => {
    const r = recordBuildResult(agreedRequest(), builder, buildResult(), T3);
    expect(recordBuildResult(r, builder, buildResult(), T3)).toBe(r);
  });

  it("refuses a result for another version, or with another spec hash", () => {
    const r = agreedRequest();
    expect(() =>
      recordBuildResult(
        r,
        builder,
        buildResult({
          source: { url: "u", version: 2, specHash: "hash-v1" },
        }),
        T3,
      )
    ).toThrowError(expect.objectContaining({
      code: "invalid_state",
      message: "The build result is for version 2, but version 1 is agreed.",
    }));
    expect(() =>
      recordBuildResult(
        r,
        builder,
        buildResult({ source: { url: "u", version: 1, specHash: "other" } }),
        T3,
      )
    ).toThrowError(expect.objectContaining({
      code: "invalid_state",
      message:
        "The build result's spec hash isn't the one agreed for version 1, so it was built from something else.",
    }));
  });

  it("refuses a result with no version or spec hash to check", () => {
    expect(() =>
      recordBuildResult(
        agreedRequest(),
        builder,
        buildResult({ source: { url: "u" } }),
        T3,
      )
    ).toThrowError(expect.objectContaining({ code: "invalid_input" }));
  });

  it("refuses a request that isn't agreed, building or released", () => {
    expect(() =>
      recordBuildResult(discussingRequest(), builder, buildResult(), T3)
    ).toThrowError(expect.objectContaining({
      code: "invalid_state",
      message:
        "Can't record a build result for a request that is discussing; it must be agreed, building or released.",
    }));
  });

  it("lets only the outcome owner or a builder record one", () => {
    const r = agreedRequest();
    const withReviewer = {
      ...r,
      participants: [...r.participants, {
        userId: reviewer.userId,
        name: reviewer.name,
        email: reviewer.email,
        role: "reviewer" as const,
        invitedBy: owner.userId,
        joinedAt: T2,
      }],
    };
    expect(() => recordBuildResult(withReviewer, reviewer, buildResult(), T3))
      .toThrowError(expect.objectContaining({ code: "not_allowed" }));
  });
});

describe("starting to build before any result", () => {
  it("moves an agreed request to building, recording who and when", () => {
    const r = startBuilding(agreedRequest(), builder, T3);
    expect(r.status).toBe("building");
    expect(r.updatedAt).toBe(T3);
    expect(r.buildResults).toEqual([]);
    expect(currentBuild(r)).toBe(undefined);
    expect(r.transitions.at(-1)).toMatchObject({
      from: "agreed",
      to: "building",
      action: "build",
      by: builder.userId,
      at: T3,
    });
  });

  it("lets the outcome owner start when they are a builder in the people list, and records them", () => {
    const ownerBuilder = { ...owner, isBuilder: true };
    const r = startBuilding(agreedRequest(), ownerBuilder, T3);
    expect(r.status).toBe("building");
    expect(r.transitions.at(-1)).toMatchObject({
      action: "build",
      by: owner.userId,
    });
  });

  it("lets only a builder start: not an outcome owner who isn't one, a reviewer or an outsider", () => {
    const r = agreedRequest();
    expect(() => startBuilding(r, owner, T3)).toThrowError(
      expect.objectContaining({
        code: "not_allowed",
        message:
          "As the outcome owner you can't start building unless you are a builder in the people list.",
      }),
    );
    const withReviewer = {
      ...r,
      participants: [...r.participants, {
        userId: reviewer.userId,
        name: reviewer.name,
        email: reviewer.email,
        role: "reviewer" as const,
        invitedBy: owner.userId,
        joinedAt: T2,
      }],
    };
    expect(() => startBuilding(withReviewer, reviewer, T3)).toThrowError(
      expect.objectContaining({
        code: "not_allowed",
        message: "As a reviewer you can't start building.",
      }),
    );
    expect(() => startBuilding(r, reviewer, T3)).toThrowError(
      expect.objectContaining({ code: "not_allowed" }),
    );
  });

  it("refuses a request that isn't agreed, including one already building or released", () => {
    expect(() => startBuilding(discussingRequest(), builder, T3))
      .toThrowError(expect.objectContaining({
        code: "invalid_state",
        message:
          "Can't start building a request that is discussing; it must be agreed.",
      }));
    const building = startBuilding(agreedRequest(), builder, T3);
    expect(() => startBuilding(building, builder, T3)).toThrowError(
      expect.objectContaining({ code: "invalid_state" }),
    );
    const released = routerTested(
      recordBuildResult(agreedRequest(), builder, releasingResult(), T3),
    );
    expect(() => startBuilding(released, builder, T3)).toThrowError(
      expect.objectContaining({ code: "invalid_state" }),
    );
  });

  it("refuses a spec agreed before recipes, as nothing built from it could be released", () => {
    expect(() => startBuilding(agreedBeforeRecipes(), builder, T3))
      .toThrowError(expect.objectContaining({
        code: "invalid_state",
        message:
          "The agreed spec has no recipe examples, so nothing built from it can be released. Revise it to add a recipe, then start building once that is agreed.",
      }));
  });

  it("refuses an agreed recipe with no examples, as saved before examples were required", () => {
    const agreed = agreedRequest();
    const empty = {
      ...agreed,
      specifications: agreed.specifications.map((s) => ({
        ...s,
        content: {
          ...s.content,
          recipe: { ...s.content.recipe!, examples: [] },
        },
      })),
    };
    expect(() => startBuilding(empty, builder, T3)).toThrowError(
      expect.objectContaining({ code: "invalid_state" }),
    );
  });

  it("starts once a revision with a recipe is agreed", () => {
    let r = revise(agreedBeforeRecipes(), owner, T3);
    r = editSpecification(r, builder, goodSpec, [], T3);
    r = propose(r, builder, T3);
    r = agree(r, owner, { version: 2, specHash: "hash-v2" }, T3);
    expect(startBuilding(r, builder, T3).status).toBe("building");
  });

  it("keeps building while an unreleased result comes in, with no second transition", () => {
    let r = startBuilding(agreedRequest(), builder, T3);
    r = recordBuildResult(r, builder, buildResult(), T3);
    expect(r.status).toBe("building");
    expect(r.buildResults).toHaveLength(1);
    expect(r.transitions.filter((t) => t.action === "build")).toHaveLength(1);
  });

  it("is released by a passing result and router test, from building", () => {
    let r = startBuilding(agreedRequest(), builder, T3);
    r = routerTested(recordBuildResult(r, builder, releasingResult(), T3));
    expect(r.status).toBe("released");
    expect(r.transitions.map((t) => `${t.from}->${t.to}:${t.action}`).slice(-2))
      .toEqual(["agreed->building:build", "building->released:release"]);
  });

  it("can be withdrawn or revised, and starts again once the new version is agreed", () => {
    const r = startBuilding(agreedRequest(), builder, T3);
    expect(withdraw(r, owner, "", T3).status).toBe("withdrawn");
    let revised = revise(r, owner, T3);
    revised = propose(revised, builder, T3);
    revised = agree(revised, owner, { version: 2, specHash: "hash-v2" }, T3);
    expect(startBuilding(revised, builder, T3).status).toBe("building");
  });
});

describe("released only when every example passes", () => {
  it("checks each example in the agreed spec against what was reported", () => {
    const r = agreedWith();
    const result = releasingResult({
      examples: [
        { phrase: "what should I order this week", passed: true },
        { phrase: "something not in the spec", passed: true },
      ],
    });
    expect(exampleChecks(r, result)).toEqual([
      {
        phrase: "what should I order this week",
        requested: false,
        outcome: "passed",
        detail: null,
        routerTest: null,
        recipeId: null,
        router: null,
      },
      {
        phrase: "what should I order next week",
        requested: false,
        outcome: "missing",
        detail: null,
        routerTest: null,
        recipeId: null,
        router: null,
      },
    ]);
  });

  it("stays building when an example fails or is missing, naming them", () => {
    const r = recordBuildResult(
      agreedWith(),
      builder,
      releasingResult({
        examples: [{
          phrase: "what should I order this week",
          passed: false,
          detail: "Answered for one week only.",
        }],
      }),
      T3,
    );
    expect(r.status).toBe("building");
    expect(releaseProblems(routerTested(r), currentBuild(r)!)).toEqual([
      'The example "what should I order this week" failed: Answered for one week only.',
      'The example "what should I order next week" wasn\'t reported.',
    ]);
  });

  it("holds the requested phrase to it like any other example", () => {
    const phrase = "what should I order this week";
    const content = {
      ...twoExamples,
      acceptanceCriteria: [
        ...twoExamples.acceptanceCriteria,
        { id: "R1", text: `"${phrase}" is answered.` },
      ],
    };
    const r = recordBuildResult(
      agreedWith(content, phrase),
      builder,
      releasingResult({
        examples: [{ phrase: "what should I order next week", passed: true }],
      }),
      T3,
    );
    expect(r.status).toBe("building");
    expect(exampleChecks(r, currentBuild(r)!.result)[0]).toMatchObject({
      phrase,
      requested: true,
      outcome: "missing",
    });
    expect(releaseProblems(routerTested(r), currentBuild(r)!)).toEqual([
      `The requested phrase "${phrase}" wasn't reported.`,
    ]);
  });

  it("isn't released before it is published, whatever the examples say", () => {
    const r = recordBuildResult(
      agreedRequest(),
      builder,
      releasingResult({ published: undefined }),
      T3,
    );
    expect(r.status).toBe("building");
    expect(releaseProblems(r, currentBuild(r)!)).toEqual([
      "It isn't published yet.",
    ]);
  });

  it("can't release a spec agreed before recipes, as it has no examples to check", () => {
    // Saved like that before recipes; it can't be proposed so any more.
    const agreed = agreedRequest();
    const old = {
      ...agreed,
      specifications: agreed.specifications.map((s) => {
        const { recipe: _, ...noRecipe } = s.content;
        return { ...s, content: noRecipe };
      }),
    };
    const r = recordBuildResult(
      old,
      builder,
      releasingResult(),
      T3,
    );
    expect(r.status).toBe("building");
    expect(releaseProblems(r, currentBuild(r)!)).toEqual([
      "The agreed spec has no recipe examples to check it against. Revise it to add a recipe.",
    ]);
  });
});

describe("after a build", () => {
  it("links a release to its registry page, named by its extension", () => {
    expect(registryUrl("@puddleworks/capture")).toBe(
      "https://swamp-club.com/extensions/@puddleworks/capture",
    );
  });

  it("revises from building or released, keeping the earlier results", () => {
    for (const result of [buildResult(), releasingResult()]) {
      const built = recordBuildResult(agreedRequest(), builder, result, T3);
      const r = revise(built, owner, T3);
      expect(r.status).toBe("discussing");
      expect(r.specifications.at(-1)).toMatchObject({
        version: 2,
        status: "draft",
      });
      expect(r.buildResults).toEqual(built.buildResults);
    }
  });

  it("refuses results for the old version once a new one is agreed", () => {
    let r = recordBuildResult(agreedRequest(), builder, releasingResult(), T3);
    r = revise(r, owner, T3);
    r = propose(r, builder, T3);
    r = agree(r, owner, { version: 2, specHash: "hash-v2" }, T3);
    expect(r.status).toBe("agreed");
    expect(currentBuild(r)).toBe(undefined);
    expect(() => recordBuildResult(r, builder, releasingResult(), T3))
      .toThrowError(expect.objectContaining({ code: "invalid_state" }));
  });

  it("refuses a revised recipe's build under the label the version before was router-tested with (#145)", () => {
    let r = routerTested(
      recordBuildResult(agreedRequest(), builder, releasingResult(), T3),
    );
    expect(r.status).toBe("released");
    r = revise(r, owner, T3);
    r = propose(r, builder, T3);
    r = agree(r, owner, { version: 2, specHash: "hash-v2" }, T3);
    const v2 = releasingResult({
      source: { ...releasingResult().source!, version: 2, specHash: "hash-v2" },
      builtAt: "2026-10-24T09:00:00.000Z",
    });
    expect(() => recordBuildResult(r, builder, v2, T3)).toThrowError(
      expect.objectContaining({
        code: "invalid_input",
        message: expect.stringContaining("2026.10.23.1"),
      }),
    );
    const fresh = recordBuildResult(r, builder, {
      ...v2,
      published: { version: "2026.10.24.1", visibility: "public" },
    }, T3);
    expect(fresh.status).toBe("building");
  });

  it("can still be exported and withdrawn while building", () => {
    const r = recordBuildResult(agreedRequest(), builder, buildResult(), T3);
    expect(recordExport(r, builder, "markdown", T3).exports).toHaveLength(1);
    expect(withdraw(r, owner, "", T3).status).toBe("withdrawn");
  });

  it("offers recording a result, export and revise, but not the build steps themselves", () => {
    const r = recordBuildResult(agreedRequest(), builder, buildResult(), T3);
    expect(allowedActions(r, builder)).toEqual([
      "revise",
      "recordBuildResult",
      "export",
      "message",
      "invite",
    ]);
  });

  it("offers a builder starting to build only while agreed", () => {
    const agreed = agreedRequest();
    expect(allowedActions(agreed, builder)).toContain("startBuilding");
    expect(allowedActions(agreed, owner)).not.toContain("startBuilding");
    expect(allowedActions(agreed, { ...owner, isBuilder: true })).toContain(
      "startBuilding",
    );
    const building = startBuilding(agreed, builder, T3);
    expect(allowedActions(building, builder)).not.toContain("startBuilding");
    expect(allowedActions(discussingRequest(), builder)).not.toContain(
      "startBuilding",
    );
    expect(allowedActions(agreedBeforeRecipes(), builder)).not.toContain(
      "startBuilding",
    );
  });

  it("reads a request saved before build results as having none", () => {
    const { buildResults: _, ...old } = agreedRequest();
    expect(upgradeRequest(old as Request).buildResults).toEqual([]);
  });
});

describe("released only once the recipe matches and the owner's router test answered", () => {
  const phrase = "what should I order this week";
  const recorded = (
    result: BuildResult = releasingResult(),
    request = agreedRequest(),
  ) => recordBuildResult(request, builder, result, T3);
  const problems = (r: Request) => releaseProblems(r, currentBuild(r)!);

  it("waits for the outcome owner to send each phrase through the published version", () => {
    const r = recorded();
    expect(r.status).toBe("building");
    expect(problems(r)).toEqual([
      `The example "${phrase}" hasn't been sent through puddlerouter with version 2026.10.23.1.`,
    ]);
    expect(routerTested(r, "answered-after-yes").status).toBe("released");
  });

  it("stays building when a phrase wasn't answered, saying what happened", () => {
    const r = recordRouterTest(recorded(), owner, {
      version: "2026.10.23.1",
      results: [{ phrase, outcome: "not-answered", note: " Went to Claude. " }],
    }, T3);
    expect(r.status).toBe("building");
    expect(problems(r)).toEqual([
      `The example "${phrase}" wasn't answered through puddlerouter: Went to Claude.`,
    ]);
    expect(r.routerTests?.at(-1)?.results[0].note).toBe("Went to Claude.");
  });

  it("counts a phrase the test left out as not sent", () => {
    const r = recordRouterTest(
      recorded(releasingResult(), agreedWith()),
      owner,
      { version: "2026.10.23.1", results: [{ phrase, outcome: "answered" }] },
      T3,
    );
    expect(problems(r)).toEqual([
      'The example "what should I order next week" wasn\'t reported.',
      'The example "what should I order next week" hasn\'t been sent through puddlerouter with version 2026.10.23.1.',
    ]);
  });

  it("lets the latest test of a version count, so a failing retest takes it back to building", () => {
    let r = routerTested(recorded());
    expect(r.status).toBe("released");
    r = routerTested(r, "not-answered");
    expect(r.status).toBe("building");
    expect(r.transitions.at(-1)).toMatchObject({
      from: "released",
      to: "building",
      by: owner.userId,
    });
    expect(routerTested(r).status).toBe("released");
  });

  it("needs a new test once a build publishes another version", () => {
    let r = routerTested(recorded());
    r = recordBuildResult(
      r,
      builder,
      releasingResult({
        published: { version: "2026.10.24.1", visibility: "public" },
        builtAt: "2026-10-24T09:00:00.000Z",
      }),
      T3,
    );
    expect(r.status).toBe("building");
    expect(problems(r)).toEqual([
      `The example "${phrase}" hasn't been sent through puddlerouter with version 2026.10.24.1.`,
    ]);
  });

  it("needs every agreed phrase in the published recipe exactly as written", () => {
    const r = routerTested(recorded(releasingResult({
      recipe: {
        id: "stock-counts",
        phrases: ["What should I order this week"],
        empty: "Nothing needs ordering.",
      },
    })));
    expect(r.status).toBe("building");
    expect(problems(r)).toEqual([
      `The published recipe doesn't have the example "${phrase}" as written.`,
    ]);
  });

  it("needs the recipe's answer when there is nothing to show to be the agreed one exactly", () => {
    const r = routerTested(recorded(releasingResult({
      recipe: {
        id: "stock-counts",
        phrases: [phrase],
        empty: "Nothing needs ordering",
      },
    })));
    expect(problems(r)).toEqual([
      'The published recipe answers "Nothing needs ordering" when there is nothing to show, not the agreed "Nothing needs ordering.".',
    ]);
  });

  it("can't release a spec that doesn't say what to answer when there is nothing to show", () => {
    const blank = {
      ...goodSpec,
      recipe: { ...goodSpec.recipe!, whenEmpty: "  " },
    };
    let r = editSpecification(discussingRequest(), builder, blank, [], T2);
    r = propose(r, builder, T2);
    r = agree(r, owner, { version: 1, specHash: "hash-v1" }, T2);
    r = routerTested(recorded(releasingResult(), r));
    expect(r.status).toBe("building");
    expect(problems(r)).toEqual([
      "Say what the answer is when there is nothing to show. Revise the spec to add it.",
    ]);
  });

  it("can't release a v1 result, which carries no recipe, whatever its router evidence", () => {
    const v1 = buildResult({
      published: { version: "2026.10.23.1", visibility: "public" },
      examples: [routedExample(phrase)],
    });
    const r = routerTested(recorded(v1));
    expect(r.status).toBe("building");
    expect(problems(r)).toEqual([
      "It is a build-result/v1, which doesn't carry the published recipe. Record a build-result/v2.",
    ]);
    // The builder's report is still there to show.
    expect(exampleChecks(r, v1)[0]).toMatchObject({
      recipeId: "stock-counts",
      router: { version: "2026.10.23.1" },
      routerTest: { outcome: "answered" },
    });
  });

  it("releases when every agreed phrase is in one of several published recipes", () => {
    const r = routerTested(recorded(severalRecipes(), agreedWith()));
    expect(problems(r)).toEqual([]);
    expect(r.status).toBe("released");
  });

  it("names a phrase no published recipe has, when there are several", () => {
    const r = routerTested(recorded(
      severalRecipes([twoRecipes[0], {
        ...twoRecipes[1],
        phrases: ["What should I order next week"],
      }]),
      agreedWith(),
    ));
    expect(r.status).toBe("building");
    expect(problems(r)).toEqual([
      'No published recipe has the example "what should I order next week" as written.',
    ]);
  });

  it("names each of several recipes whose answer when there is nothing to show isn't the agreed one", () => {
    const r = routerTested(recorded(
      severalRecipes([twoRecipes[0], {
        ...twoRecipes[1],
        empty: "Nothing to order",
      }]),
      agreedWith(),
    ));
    expect(problems(r)).toEqual([
      'The published recipe "agent-exchange-hand" answers "Nothing to order" when there is nothing to show, not the agreed "Nothing needs ordering.".',
    ]);
  });

  it("changes nothing when the same test is recorded again", () => {
    const r = routerTested(recorded());
    expect(routerTested(r, "answered", "2026-10-24T09:00:00.000Z")).toBe(r);
  });

  it("lets only the outcome owner record a router test", () => {
    const r = recorded();
    const test = {
      version: "2026.10.23.1",
      results: [{ phrase, outcome: "answered" as const }],
    };
    expect(() => recordRouterTest(r, builder, test, T3)).toThrowError(
      expect.objectContaining({
        code: "not_allowed",
        message: "As a builder you can't record a puddlerouter test.",
      }),
    );
    expect(() => recordRouterTest(r, reviewer, test, T3)).toThrowError(
      expect.objectContaining({ code: "not_allowed" }),
    );
  });

  it("refuses a test of another version, of a phrase not agreed, or of one twice", () => {
    const r = recorded();
    const refuse = (test: Parameters<typeof recordRouterTest>[2]) =>
      expect(() => recordRouterTest(r, owner, test, T3)).toThrowError(
        expect.objectContaining({ code: "invalid_input" }),
      );
    refuse({
      version: "2026.10.22.9",
      results: [{ phrase, outcome: "answered" }],
    });
    refuse({
      version: "2026.10.23.1",
      results: [{ phrase: "something else", outcome: "answered" }],
    });
    refuse({
      version: "2026.10.23.1",
      results: [
        { phrase, outcome: "answered" },
        { phrase, outcome: "not-answered" },
      ],
    });
  });

  it("refuses a test before anything is published", () => {
    const r = recordBuildResult(agreedRequest(), builder, buildResult(), T3);
    expect(() =>
      recordRouterTest(r, owner, {
        version: "2026.10.23.1",
        results: [{ phrase, outcome: "answered" }],
      }, T3)
    ).toThrowError(expect.objectContaining({ code: "invalid_state" }));
  });

  it("reads a request saved before router tests as having none", () => {
    const { routerTests: _, ...old } = recorded();
    expect(problems(old as Request)).toHaveLength(1);
  });
});

describe("a recorded build gains examples under its own label (#166)", () => {
  const A = "what should I order this week";
  const B = "what should I order next week";
  const T4 = "2026-10-23T14:00:00.000Z";
  const refused = "was already used on this request for something else";
  /** releasingResult for twoExamples, recorded without examples. */
  const bare = (() => {
    const { examples: _, ...rest } = releasingResult();
    return rest as BuildResult;
  })();
  const withExamples = (examples: { phrase: string; passed: boolean }[]) =>
    ({ ...bare, examples }) as BuildResult;
  const both = [{ phrase: A, passed: true }, { phrase: B, passed: true }];
  /** Built without examples, then router-tested: everything but the report. */
  const tested = () =>
    routerTested(recordBuildResult(agreedWith(), builder, bare, T3));

  it("records the same build plus examples and releases on the stored test", () => {
    const before = tested();
    expect(before.status).toBe("building");
    expect(releaseProblems(before, currentBuild(before)!)).toEqual([
      `The example "${A}" wasn't reported.`,
      `The example "${B}" wasn't reported.`,
    ]);
    const r = recordBuildResult(before, builder, withExamples(both), T4);
    expect(r.status).toBe("released");
    expect(r.routerTests).toEqual(before.routerTests);
    expect(r.buildResults).toHaveLength(2);
    expect(r.buildResults[0]).toEqual(before.buildResults[0]);
    expect(r.buildResults[1]).toEqual({
      specVersion: 1,
      recordedBy: builder.userId,
      recordedAt: T4,
      result: withExamples(both),
      addsExamples: true,
    });
    expect(currentBuild(r)).toBe(r.buildResults[1]);
    // Recording it again changes nothing.
    expect(recordBuildResult(r, builder, withExamples(both), T4)).toBe(r);
  });

  it("lets the outcome owner add them as well as a builder", () => {
    const r = recordBuildResult(tested(), owner, withExamples(both), T4);
    expect(r.status).toBe("released");
  });

  it("refuses anyone else", () => {
    expect(() => recordBuildResult(tested(), reviewer, withExamples(both), T4))
      .toThrowError(expect.objectContaining({ code: "not_allowed" }));
  });

  it("adds phrases to examples already reported", () => {
    let r = recordBuildResult(
      agreedWith(),
      builder,
      withExamples([both[0]]),
      T3,
    );
    r = routerTested(r);
    expect(r.status).toBe("building");
    r = recordBuildResult(r, builder, withExamples([both[1], both[0]]), T4);
    expect(r.status).toBe("released");
    expect(r.buildResults.at(-1)!.addsExamples).toBe(true);
  });

  it("refuses any other change under the label, even only builtAt", () => {
    const before = tested();
    const changed: [string, BuildResult][] = [
      ["builtAt", {
        ...withExamples(both),
        builtAt: "2026-10-23T12:00:01.000Z",
      }],
      ["pullRequest", {
        ...withExamples(both),
        pullRequest: "https://github.com/example/stock-counts/pull/2",
      } as BuildResult],
      ["visibility", {
        ...withExamples(both),
        published: { version: "2026.10.23.1", visibility: "private" },
      } as BuildResult],
    ];
    for (const [, result] of changed) {
      expect(() => recordBuildResult(before, builder, result, T4))
        .toThrowError(expect.objectContaining({
          code: "invalid_input",
          message: expect.stringContaining(refused),
        }));
    }
  });

  it("refuses changing or removing an example already stored", () => {
    const stored = routerTested(
      recordBuildResult(agreedWith(), builder, withExamples([both[0]]), T3),
    );
    const rows: [string, { phrase: string; passed: boolean }[]][] = [
      ["changed", [{ phrase: A, passed: false }, both[1]]],
      ["removed", [both[1]]],
      ["emptied", []],
      ["an old phrase twice", [both[0], { phrase: A, passed: true }, both[1]]],
      ["added twice", [both[0], both[1], { phrase: B, passed: false }]],
    ];
    for (const [, examples] of rows) {
      expect(
        () => recordBuildResult(stored, builder, withExamples(examples), T4),
      ).toThrowError(expect.objectContaining({
        code: "invalid_input",
        message: expect.stringContaining(refused),
      }));
    }
  });

  it("refuses the same examples in another order, as nothing is added", () => {
    const stored = routerTested(
      recordBuildResult(agreedWith(), builder, withExamples(both), T3),
    );
    expect(() =>
      recordBuildResult(stored, builder, withExamples([both[1], both[0]]), T4)
    ).toThrowError(expect.objectContaining({
      code: "invalid_input",
      message: expect.stringContaining(refused),
    }));
  });

  it("compares with the last rebuild recorded under the label", () => {
    const rebuilt = { ...bare, builtAt: "2026-10-23T12:30:00.000Z" };
    const r = recordBuildResult(tested(), builder, rebuilt, T4);
    expect(r.buildResults).toHaveLength(2);
    const added = recordBuildResult(r, builder, {
      ...rebuilt,
      examples: both,
    } as BuildResult, T4);
    expect(added.status).toBe("released");
    expect(added.buildResults.at(-1)!.addsExamples).toBe(true);
    expect(() => recordBuildResult(r, builder, withExamples(both), T4))
      .toThrowError(expect.objectContaining({ code: "invalid_input" }));
  });

  it("leaves a newer build current when an older one gains examples", () => {
    const r = recordBuildResult(tested(), builder, {
      ...bare,
      published: { version: "2026.10.23.2", visibility: "public" },
      builtAt: "2026-10-23T12:30:00.000Z",
    } as BuildResult, T4);
    const added = recordBuildResult(r, builder, withExamples(both), T4);
    expect(added.buildResults.at(-1)!.addsExamples).toBe(true);
    expect(currentBuild(added)!.result.published!.version).toBe(
      "2026.10.23.2",
    );
    expect(added.status).toBe("building");
  });
});
