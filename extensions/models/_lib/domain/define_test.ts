import { describe, expect, it } from "./test_bdd.ts";
import {
  agree,
  editSpecification,
  propose,
  type Request,
  specHashInput,
  type SpecificationContent,
  specificationProblems,
  toMarkdown,
  toOutcomeSpecV1,
} from "./index.ts";
import {
  builder,
  discussingRequest,
  goodSpec,
  owner,
  T1,
  T2,
} from "./test_fixtures.ts";

const effects = { kind: "read" as const, changes: [] };

/** A low-risk, small spec: criteria, effects and its recipe, nothing else said. */
const light: SpecificationContent = {
  ...goodSpec,
  problemStatement: "",
  desiredOutcome: "",
  scope: { in: [], out: [] },
  constraints: [],
  assumptions: [],
  effects,
  risk: "low",
  complexity: "small",
};

/** What medium or high risk also needs. */
const assured = {
  security: ["Reads stock levels only; no customer data"],
  approvers: ["Ian from IT"],
  environment: "The desk Mac, with the stock vault",
  operationalExpectations: ["Olive is told when a weekly run fails"],
};

describe("proportionate Define", () => {
  it("holds a spec that says neither risk nor size to the full spec, as before", () => {
    expect(specificationProblems(goodSpec)).toEqual([]);
    expect(
      specificationProblems({
        ...light,
        risk: undefined,
        complexity: undefined,
      }),
    )
      .toEqual([
        "Problem statement is empty.",
        "Desired outcome is empty.",
        "Nothing is in scope.",
      ]);
  });

  it("asks a low-risk, small spec only for acceptance criteria and effects", () => {
    expect(specificationProblems(light)).toEqual([]);
    const { effects: _, ...noEffects } = light;
    expect(specificationProblems(noEffects)).toEqual([
      "Say whether it only reads or changes things (effects): the outcome owner agrees to them.",
    ]);
    expect(specificationProblems({ ...light, acceptanceCriteria: [] }))
      .toEqual(["There are no acceptance criteria."]);
  });

  it("still needs a recipe spec's recipe, which is what it is released on", () => {
    const { recipe: _, ...noRecipe } = light;
    expect(specificationProblems(noRecipe)).toEqual([
      "The recipe has no examples: give at least one phrase it must answer, and what the answer shows.",
    ]);
  });

  it("asks a large spec at low risk for the full spec and effects, but not what higher risk needs", () => {
    expect(specificationProblems({ ...light, complexity: "large" })).toEqual([
      "Problem statement is empty.",
      "Desired outcome is empty.",
      "Nothing is in scope.",
    ]);
    expect(
      specificationProblems({
        ...goodSpec,
        risk: "low",
        complexity: "large",
        effects,
      }),
    ).toEqual([]);
  });

  it("asks a medium or high risk spec, small or large, for security, approvers, environment and operations", () => {
    const full = { ...goodSpec, effects, complexity: "small" as const };
    for (const risk of ["medium", "high"] as const) {
      expect(specificationProblems({ ...full, risk })).toEqual([
        `At ${risk} risk, say what it must keep safe, and how (security).`,
        `At ${risk} risk, say who else must approve it besides the outcome owner (approvers).`,
        `At ${risk} risk, say where it runs (environment).`,
        `At ${risk} risk, say what is expected of it once it is running (operationalExpectations).`,
      ]);
      expect(specificationProblems({ ...full, risk, ...assured })).toEqual([]);
    }
    // Small doesn't make a riskier spec light.
    expect(
      specificationProblems({ ...light, risk: "medium", ...assured }),
    ).toEqual([
      "Problem statement is empty.",
      "Desired outcome is empty.",
      "Nothing is in scope.",
    ]);
    expect(
      specificationProblems({
        ...full,
        risk: "high",
        ...assured,
        security: [" "],
        environment: "",
      }),
    ).toEqual([
      "At high risk, say what it must keep safe, and how (security).",
      "At high risk, say where it runs (environment).",
    ]);
  });

  it("wants risk and size said together", () => {
    const { complexity: _, ...riskOnly } = light;
    const message =
      "Say both how risky it is (risk: low, medium or high) and how big it is (complexity: small or large), or neither.";
    expect(specificationProblems({ ...goodSpec, ...riskOnly })).toContain(
      message,
    );
    expect(specificationProblems({ ...goodSpec, complexity: "small" }))
      .toContain(message);
  });

  it("keeps risk, size and what higher risk needs when an edit leaves them out", () => {
    let r = editSpecification(
      discussingRequest(),
      builder,
      { ...goodSpec, effects, risk: "high", complexity: "large", ...assured },
      [],
      T1,
    );
    r = editSpecification(r, builder, goodSpec, [], T1);
    expect(r.specifications[0].content).toMatchObject({
      risk: "high",
      complexity: "large",
      ...assured,
    });
  });

  it("lets the outcome owner agree a light spec", () => {
    let r: Request = editSpecification(
      discussingRequest(),
      builder,
      light,
      [],
      T1,
    );
    r = propose(r, builder, T1);
    r = agree(r, owner, { version: 1, specHash: "hash-v1" }, T2);
    expect(r.status).toBe("agreed");
    const md = toMarkdown(toOutcomeSpecV1(r, T2, "http://x/requests/r-1"));
    expect(md).toContain(
      "## Risk and size\n\nlow risk, small. The light Define: the outcome owner agreed its acceptance criteria and effects.",
    );
    expect(md).not.toContain("## Security");
  });
});

describe("the spec hash covers risk, size and what higher risk needs", () => {
  const high = {
    ...goodSpec,
    effects,
    risk: "high" as const,
    complexity: "large" as const,
    ...assured,
  };

  it("changes when any of them changes", () => {
    const changed: SpecificationContent[] = [
      { ...high, risk: "medium" },
      { ...high, complexity: "small" },
      { ...high, security: ["Reads everything"] },
      { ...high, approvers: [] },
      { ...high, environment: "Anywhere" },
      { ...high, operationalExpectations: ["None"] },
    ];
    for (const c of changed) {
      expect(specHashInput(c) === specHashInput(high)).toBe(false);
    }
  });

  it("leaves a spec without them hashing as it did before", () => {
    const r = editSpecification(discussingRequest(), builder, goodSpec, [], T1);
    expect(Object.keys(r.specifications[0].content).sort()).toEqual(
      Object.keys(goodSpec).sort(),
    );
    expect(specHashInput(r.specifications[0].content)).toBe(
      specHashInput(goodSpec),
    );
  });
});
