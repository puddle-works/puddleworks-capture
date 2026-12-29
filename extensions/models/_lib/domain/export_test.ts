import { readFileSync } from "node:fs";
import { describe, expect, it } from "./test_bdd.ts";
import {
  canonicalJson,
  OUTCOME_SPEC_V1,
  OutcomeSpecV1Schema,
  postMessage,
  specHashInput,
  SpecificationContentSchema,
  toMarkdown,
  toOutcomeSpecV1,
} from "./index.ts";
import {
  agreedRequest,
  builder,
  discussingRequest,
  goodSpec,
  owner,
  T2,
} from "./test_fixtures.ts";

const PAGE = "https://capture.example/requests/r-1";

describe("canonical JSON", () => {
  it("sorts keys at every depth and keeps array order", () => {
    expect(canonicalJson({ b: 1, a: { d: [2, 1], c: null } })).toBe(
      '{"a":{"c":null,"d":[2,1]},"b":1}',
    );
  });

  it("gives the same text for the same spec whatever the key order", () => {
    const shuffled = {
      ...goodSpec,
      problemStatement: goodSpec.problemStatement,
    };
    const reordered = Object.fromEntries(Object.entries(shuffled).reverse());
    expect(specHashInput(reordered as typeof goodSpec)).toBe(
      specHashInput(goodSpec),
    );
  });
});

describe("outcome-spec/v1", () => {
  it("is the agreed spec, the agreement and the people, nothing about how to build it", () => {
    const doc = toOutcomeSpecV1(agreedRequest(), T2, PAGE);
    expect(doc).toEqual({
      format: OUTCOME_SPEC_V1,
      request: {
        id: "r-1",
        title: "Stock counts",
        initialDescription: "We count stock every Friday.",
        currentProcess: "Paper sheet, then a spreadsheet.",
        url: PAGE,
      },
      specification: { version: 1, ...goodSpec },
      agreement: {
        agreedBy: { name: owner.name, email: owner.email },
        agreedAt: T2,
        specHash: "hash-v1",
      },
      participants: [
        { role: "outcome_owner", name: owner.name, email: owner.email },
        { role: "builder", name: builder.name, email: builder.email },
      ],
      openQuestions: [],
      exportedAt: T2,
    });
    expect(OutcomeSpecV1Schema.parse(doc)).toEqual(doc);
  });

  it("carries the agreed effects unchanged, and leaves them out when there are none", () => {
    const effects = {
      kind: "write" as const,
      changes: ["removes git worktrees"],
    };
    const r = agreedRequest();
    const withEffects = {
      ...r,
      specifications: r.specifications.map((s) => ({
        ...s,
        content: { ...s.content, effects },
      })),
    };
    const doc = toOutcomeSpecV1(withEffects, T2, PAGE);
    expect(doc.specification.effects).toEqual(effects);
    expect(OutcomeSpecV1Schema.parse(doc).specification.effects).toEqual(
      effects,
    );
    expect("effects" in toOutcomeSpecV1(r, T2, PAGE).specification).toBe(
      false,
    );
  });

  it("carries the requested phrase, and leaves it out when there is none", () => {
    const r = { ...agreedRequest(), requestedPhrase: "what should I order" };
    expect(toOutcomeSpecV1(r, T2, PAGE).request.requestedPhrase).toBe(
      "what should I order",
    );
    expect(
      "requestedPhrase" in toOutcomeSpecV1(agreedRequest(), T2, PAGE).request,
    )
      .toBe(false);
  });

  it("still reads a spec agreed before recipes", () => {
    const { recipe: _, ...noRecipe } = goodSpec;
    const r = agreedRequest();
    const old = {
      ...r,
      specifications: [{ ...r.specifications[0], content: noRecipe }],
    };
    const doc = toOutcomeSpecV1(old, T2, PAGE);
    expect(OutcomeSpecV1Schema.parse(doc)).toEqual(doc);
    expect(toMarkdown(doc)).toContain("## Recipe\n\nNone.\n");
  });

  it("lists questions asked after agreement", () => {
    const r = postMessage(agreedRequest(), builder, {
      id: "q9",
      kind: "question",
      body: "Which printer?",
    }, T2);
    expect(toOutcomeSpecV1(r, T2, PAGE).openQuestions).toEqual([
      { question: "Which printer?", askedBy: builder.name, askedAt: T2 },
    ]);
  });

  it("refuses a request with nothing agreed", () => {
    expect(() => toOutcomeSpecV1(discussingRequest(), T2, PAGE))
      .toThrowError(expect.objectContaining({ code: "invalid_state" }));
  });

  it("matches the example file", () => {
    const example = JSON.parse(
      readFileSync(
        new URL("./examples/outcome-spec-v1.example.json", import.meta.url),
        "utf8",
      ),
    );
    expect(OutcomeSpecV1Schema.parse(example)).toEqual(example);
    expect(example.format).toBe(OUTCOME_SPEC_V1);
  });

  it("gives the example the hash of its own specification", async () => {
    const example = OutcomeSpecV1Schema.parse(JSON.parse(
      readFileSync(
        new URL("./examples/outcome-spec-v1.example.json", import.meta.url),
        "utf8",
      ),
    ));
    // Only the content is hashed: not its version or change summary.
    const content = SpecificationContentSchema.parse(example.specification);
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(specHashInput(content)),
    );
    expect(example.agreement.specHash).toBe(
      [...new Uint8Array(digest)]
        .map((b) => b.toString(16).padStart(2, "0")).join(""),
    );
  });

  it("rejects a request link that isn't a URL", () => {
    const doc = toOutcomeSpecV1(agreedRequest(), T2, "/requests/r-1");
    expect(OutcomeSpecV1Schema.safeParse(doc).success).toBe(false);
  });

  it("rejects a document with a different format string", () => {
    const doc = {
      ...toOutcomeSpecV1(agreedRequest(), T2, PAGE),
      format: "puddleworks.dev/app-spec/v1",
    };
    expect(OutcomeSpecV1Schema.safeParse(doc).success).toBe(false);
  });
});

describe("Markdown", () => {
  it("reads as a document anyone can pick up", () => {
    expect(toMarkdown(toOutcomeSpecV1(agreedRequest(), T2, PAGE))).toBe(
      `# Stock counts

Outcome specification, version 1. Agreed by Olive Owner (olive@example.com) on 2026-10-22.

## Problem

Weekly stock counts are typed into a spreadsheet by hand.

## Desired outcome

Counts are entered once and the order list is ready.

## In scope

- Entering counts
- Order list

## Out of scope

- Supplier ordering

## Constraints

- Works on a phone in the stockroom

## Assumptions

- One stockroom

## Acceptance criteria

- [ ] **AC1** A count can be entered in under a minute
- [ ] **AC2** The order list matches the spreadsheet for last week

## Recipe

| Phrase | Answer |
| --- | --- |
| what should I order this week | Each item to order and how many. |

When there is nothing to show: Nothing needs ordering.

## Reads or writes

Not said, so treat it as changing things: ask before running it.

## Open questions

None.

## How it is done today

Paper sheet, then a spreadsheet.

## People

- Olive Owner (olive@example.com), outcome owner
- Bea Builder (bea@example.com), builder

---

puddleworks.dev/outcome-spec/v1 · [request r-1](https://capture.example/requests/r-1) · spec hash hash-v1
`,
    );
  });

  it("writes None. for empty lists", () => {
    const doc = toOutcomeSpecV1(agreedRequest(), T2, PAGE);
    const md = toMarkdown({
      ...doc,
      specification: { ...doc.specification, constraints: [] },
    });
    expect(md).toContain("## Constraints\n\nNone.\n");
  });

  it("shows the requested phrase, the pieces and where to start", () => {
    const doc = toOutcomeSpecV1(
      { ...agreedRequest(), requestedPhrase: "what should I order this week" },
      T2,
      PAGE,
    );
    const md = toMarkdown({
      ...doc,
      specification: {
        ...doc.specification,
        recipe: {
          examples: [{ phrase: "what's in a|b", answer: "Two\nlines" }],
          pieces: [{ name: "repo", shape: "repo" }],
          whenEmpty: "",
          candidateExtensions: ["@example/stock"],
        },
      },
    });
    expect(md).toContain(
      `## Recipe

Requested as: "what should I order this week"

| Phrase | Answer |
| --- | --- |
| what's in a\\|b | Two lines |

Taken from the phrase: repo (repo).

Extensions to start from: @example/stock.

## Reads or writes`,
    );
  });

  it("says whether it reads or writes, and what it changes", () => {
    const doc = toOutcomeSpecV1(agreedRequest(), T2, PAGE);
    const withEffects = (effects: typeof doc.specification.effects) =>
      toMarkdown({ ...doc, specification: { ...doc.specification, effects } });
    expect(withEffects({ kind: "read", changes: [] })).toContain(
      "## Reads or writes\n\nIt only reads; it changes nothing.\n",
    );
    expect(
      withEffects({
        kind: "write",
        changes: ["deletes merged branches", "pulls main"],
      }),
    ).toContain(
      "## Reads or writes\n\nIt changes things:\n\n- deletes merged branches\n- pulls main\n",
    );
  });

  it("says whether it builds a new extension or updates which one", () => {
    const doc = toOutcomeSpecV1(agreedRequest(), T2, PAGE);
    const withChange = (change: typeof doc.specification.change) =>
      toMarkdown({ ...doc, specification: { ...doc.specification, change } });
    expect(
      withChange({ kind: "update", extension: "@puddleworks/stock" }),
    ).toContain(
      "## Reads or writes\n\nNot said, so treat it as changing things: ask before running it.\n\n## New or an update\n\nIt updates the published @puddleworks/stock.\n\n## Open questions",
    );
    expect(withChange({ kind: "new" })).toContain(
      "## New or an update\n\nIt builds a new extension.\n",
    );
  });
});
