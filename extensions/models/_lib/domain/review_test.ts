import { describe, expect, it } from "./test_bdd.ts";
import {
  inviteParticipant,
  openQuestions,
  recordReview,
  reviewPrompt,
} from "./index.ts";
import {
  builder,
  discussingRequest,
  goodSpec,
  owner,
  readyRequest,
  reviewer,
  T2,
} from "./test_fixtures.ts";

/** Ready for agreement, with the reviewer on it. */
function reviewing() {
  return inviteParticipant(readyRequest(), owner, reviewer, "reviewer", T2);
}

function ids() {
  let n = 0;
  return () => `m${++n}`;
}

const findings = [
  { id: "F1", text: "AC1 doesn't say who enters the count." },
  { id: "F2", text: "Nothing says what happens to last week's counts." },
];

describe("recording a review", () => {
  it("posts each finding as a question and the verdict as a decision", () => {
    const r = recordReview(
      reviewing(),
      reviewer,
      {
        verdict: "minor_revision",
        summary: "Two small gaps.",
        findings,
      },
      { newId: ids() },
      T2,
    );
    expect(r.messages.map((m) => [m.id, m.kind, m.authorId])).toEqual([
      ["m1", "question", reviewer.userId],
      ["m2", "question", reviewer.userId],
      ["m3", "decision", reviewer.userId],
    ]);
    expect(r.messages[0].body).toBe(
      "F1: AC1 doesn't say who enters the count.",
    );
    expect(r.messages[2].body).toBe(
      "Review of version 1: minor revision. Two small gaps.",
    );
    expect(openQuestions(r)).toHaveLength(2);
    // A minor revision leaves it up for agreement, waiting on the questions.
    expect(r.status).toBe("ready_for_agreement");
  });

  it("asks for changes on a major revision or when it isn't safe", () => {
    for (const verdict of ["major_revision", "not_safe"] as const) {
      const r = recordReview(
        reviewing(),
        reviewer,
        {
          verdict,
          summary: "",
          findings,
        },
        { newId: ids() },
        T2,
      );
      expect(r.status).toBe("discussing");
      expect(r.specifications.at(-1)!.status).toBe("changes_requested");
      expect(r.transitions.at(-1)).toMatchObject({
        action: "requestChanges",
        by: reviewer.userId,
      });
    }
  });

  it("records a ready verdict with no findings as a decision only", () => {
    const r = recordReview(
      reviewing(),
      reviewer,
      {
        verdict: "ready",
        findings: [],
      },
      { newId: ids() },
      T2,
    );
    expect(r.messages.map((m) => m.kind)).toEqual(["decision"]);
    expect(r.messages[0].body).toBe(
      "Review of version 1: ready. No findings.",
    );
    expect(r.status).toBe("ready_for_agreement");
  });

  it("refuses anyone who isn't a reviewer on the request", () => {
    for (const who of [owner, builder]) {
      expect(() =>
        recordReview(reviewing(), who, { verdict: "ready", findings: [] }, {
          newId: ids(),
        }, T2)
      ).toThrowError(expect.objectContaining({ code: "not_allowed" }));
    }
  });

  it("refuses a request that isn't ready for agreement", () => {
    const r = inviteParticipant(
      discussingRequest(),
      owner,
      reviewer,
      "reviewer",
      T2,
    );
    expect(() =>
      recordReview(r, reviewer, { verdict: "ready", findings: [] }, {
        newId: ids(),
      }, T2)
    ).toThrowError(expect.objectContaining({ code: "invalid_state" }));
  });

  it("refuses a review of another version than the one up for agreement", () => {
    expect(() =>
      recordReview(reviewing(), reviewer, { verdict: "ready", findings: [] }, {
        newId: ids(),
        version: 2,
      }, T2)
    ).toThrowError(expect.objectContaining({ code: "invalid_state" }));
  });

  it("refuses badly shaped findings", () => {
    const bad: unknown[] = [
      { verdict: "fine", findings: [] },
      { verdict: "ready" },
      { verdict: "ready", findings: [{ id: "F1" }] },
      { verdict: "ready", findings: [{ id: "", text: "x" }] },
      { verdict: "ready", findings: [{ id: "F1", text: " " }] },
      { verdict: "ready", findings: [findings[0], findings[0]] },
    ];
    for (const review of bad) {
      expect(() =>
        // deno-lint-ignore no-explicit-any
        recordReview(reviewing(), reviewer, review as any, {
          newId: ids(),
        }, T2)
      ).toThrowError(expect.objectContaining({ code: "invalid_input" }));
    }
  });
});

describe("the review prompt", () => {
  it("holds the frozen specification and asks for the review as JSON", () => {
    const prompt = reviewPrompt(reviewing());
    expect(prompt).toMatch(/Stock counts/);
    expect(prompt).toMatch(/version 1/);
    for (const { id, text } of goodSpec.acceptanceCriteria) {
      expect(prompt).toMatch(new RegExp(`${id}.*${text}`));
    }
    expect(prompt).toMatch(/Supplier ordering/);
    expect(prompt).toMatch(/"verdict"/);
    expect(prompt).toMatch(
      /ready \| minor_revision \| major_revision \| not_safe/,
    );
  });

  it("holds the recipe's examples and asks whether they can be checked", () => {
    const prompt = reviewPrompt(reviewing());
    expect(prompt).toContain(
      "Recipe examples (phrase → answer):\n- what should I order this week → Each item to order and how many.",
    );
    expect(prompt).toContain(
      "When there is nothing to show:\nNothing needs ordering.",
    );
    expect(prompt).toMatch(/Recipe: could someone who wasn't there/);
  });

  it("lists the extensions to start from as a hint, and flags one named anywhere else unless a constraint says why", () => {
    const r = reviewing();
    const prompt = reviewPrompt({
      ...r,
      specifications: r.specifications.map((s) => ({
        ...s,
        content: {
          ...s.content,
          desiredOutcome: "A behavior built on @x/y that counts stock.",
          recipe: { ...s.content.recipe!, candidateExtensions: ["@x/y"] },
        },
      })),
    });
    expect(prompt).toContain(
      "Extensions to start from (a hint for the builder, not a requirement):\n- @x/y",
    );
    expect(prompt).toMatch(
      /Anywhere else, an extension, package, library or SDK to build on or with, or a name for what will be built, is how to build it: flag it/,
    );
    expect(prompt).toMatch(
      /except in a constraint that says why the requester must have it, such as "Must use @x\/y because the platform team only supports it"/,
    );
    expect(reviewPrompt(reviewing())).toContain(
      "Extensions to start from (a hint for the builder, not a requirement):\n(none)",
    );
  });

  // A published recipe's empty answer must be the agreed whenEmpty word for
  // word, so a whenEmpty that describes the answer can never be released.
  it("asks for whenEmpty as the words shown, and points out one that describes them", () => {
    const withEmpty = (whenEmpty: string) => {
      const r = reviewing();
      const spec = r.specifications.at(-1)!;
      spec.content = {
        ...spec.content,
        recipe: { ...spec.content.recipe!, whenEmpty },
      };
      return reviewPrompt(r);
    };
    const words = withEmpty("Nothing needs ordering.");
    expect(words).toContain("word for word");
    expect(words.includes("reads as a description")).toBe(false);
    for (
      const description of [
        "Says there is nothing to clean up.",
        "The repository's name, saying it has no open issues.",
        "shows that no stock is low",
      ]
    ) {
      expect(withEmpty(description)).toContain(
        `Capture notes that whenEmpty, "${description}", reads as a description of the answer, not the words shown.`,
      );
    }
  });

  it("isn't given the discussion", () => {
    const r = reviewing();
    const prompt = reviewPrompt({
      ...r,
      messages: [{
        id: "m1",
        authorId: owner.userId,
        authorName: owner.name,
        kind: "comment",
        body: "Secret discussion point",
        createdAt: T2,
        resolvedAt: null,
        resolvedBy: null,
        resolutionMessageId: null,
      }],
    });
    expect(prompt.includes("Secret discussion point")).toBe(false);
  });
});
