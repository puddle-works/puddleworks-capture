// The weekly triage clears the owner's drafts by the rules they set and ranks the
// rest; it never touches anyone else's.
import { describe, expect, it } from "./test_bdd.ts";
import {
  planTriage,
  quickCloseAsDuplicate,
  reopen,
  type Request,
  type Requester,
  titleSimilarity,
  triageMessage,
} from "./index.ts";
import {
  agreedRequest,
  colleague,
  draftRequest,
  owner,
} from "./test_fixtures.ts";

const NOW = "2026-12-18T09:00:00.000Z";
const daysAgo = (n: number) =>
  new Date(Date.parse(NOW) - n * 86_400_000).toISOString();

function draft(
  number: number,
  title: string,
  more: Partial<Request> & {
    sessions?: number;
    score?: number;
    named?: string;
  } = {},
) {
  const { sessions = 2, score = 7, named, ...rest } = more;
  return {
    number,
    request: {
      ...draftRequest(),
      id: `r-${number}`,
      title,
      initialDescription:
        `Dredge found this in ${sessions} agent sessions (Amp) and suggests a behavior named ${
          named ?? "@x/unnamed"
        }. Scores out of 10: swampability ${score}, fun 5.`,
      createdAt: daysAgo(10),
      updatedAt: daysAgo(10),
      ...rest,
    } as Request,
  };
}

describe("planTriage", () => {
  const all = [
    {
      number: 1,
      request: {
        ...agreedRequest(),
        id: "r-1",
        title: "Scan git history for leaked secrets",
      },
    },
    {
      number: 2,
      request: {
        ...draftRequest(),
        id: "r-2",
        title: "Rotate expiring cloud tokens",
        status: "withdrawn" as const,
      },
    },
    draft(3, "Scan git history for secrets"),
    draft(4, "Rotate cloud tokens before expiring"),
    draft(5, "Summarise failing CI runs nightly", { sessions: 3 }),
    draft(6, "Nightly: summarise failing CI runs", { sessions: 4 }),
    draft(7, "Recipe wanted: cd ~/dev/builder-workbench"),
    draft(8, "Check registry versions", { named: "@puddleworks/branch-check" }),
    draft(9, "Pin registry extension versions", {
      named: "@puddleworks/version-pin",
      sessions: 6,
      score: 8,
    }),
    draft(10, "Archive merged worktrees", { updatedAt: daysAgo(61) }),
    draft(11, "Tidy stale branches", {
      updatedAt: daysAgo(90),
      requesters: [{
        name: "Payments",
        email: null,
        sourceRef: "h:1",
        note: "",
        addedBy: "u",
        addedAt: daysAgo(90),
      }],
    }),
    draft(12, "Export billing usage", {
      updatedAt: daysAgo(59),
      sessions: 6,
      score: 7,
    }),
    draft(13, "Scan git history for secrets", {
      outcomeOwnerId: colleague.userId,
    }),
  ];
  const plan = planTriage(all, owner.userId, {
    now: NOW,
    published: ["@puddleworks/branch-check"],
  });
  const step = (n: number) => plan.actions.find((a) => a.number === n);

  it("closes a repeat into the request past draft, or withdraws it when that one is closed", () => {
    expect(step(3)).toMatchObject({
      step: "close_as_duplicate",
      of: { number: 1 },
      rule: "repeats #1",
    });
    expect(step(4)).toMatchObject({
      step: "withdraw",
      rule: "repeats #2, which is withdrawn",
    });
  });

  it("closes the later of two alike drafts into the earlier, which counts it as asked again", () => {
    expect(step(6)).toMatchObject({
      step: "close_as_duplicate",
      of: { number: 5 },
    });
    expect(step(5)).toBe(undefined);
    expect(plan.shortlist.find((s) => s.number === 5)!.asked).toBe(4);
  });

  it("withdraws one-off commands and published extensions, not unpublished ones", () => {
    expect(step(7)?.step).toBe("withdraw");
    expect(step(8)?.rule).toBe(
      "@puddleworks/branch-check is already published; improve it there",
    );
    expect(step(9)).toBe(undefined);
  });

  it("ages out a draft untouched 60 days that nobody else asked for", () => {
    expect(step(10)?.rule).toBe("untouched for 60 days, and nobody else asked");
    expect(step(11)).toBe(undefined);
    expect(step(12)).toBe(undefined);
  });

  it("leaves another owner's drafts alone, and ranks by asked, then score", () => {
    expect(step(13)).toBe(undefined);
    expect(plan.shortlist.map((s) => s.number)).toEqual([9, 12, 5, 11]);
    expect(plan.shortlist[0].suggestion).toBe("submit");
    expect(plan.shortlist[3].suggestion).toBe("leave");
    expect(plan.remaining).toBe(4);
  });

  it("picks the same steps to check on a rerun, and names them in the message", () => {
    const again = planTriage(all, owner.userId, {
      now: NOW,
      published: ["@puddleworks/branch-check"],
    });
    expect(plan.spotChecks).toHaveLength(5);
    expect(again.spotChecks).toEqual(plan.spotChecks);
    const text = triageMessage(plan, false);
    expect(text).toContain("#9 Pin registry extension versions: asked 6 times");
    expect(text.match(/Please check\./g)).toHaveLength(5);
  });
});

describe("a duplicate closing Quick Agree made", () => {
  it("can be reopened, which drops the link to the request it repeated", () => {
    const agent = {
      userId: "u-agent",
      name: "Quick Agree",
      email: "qa@example.com",
      isBuilder: false,
      actsFor: owner.email,
    };
    const of = { ...draftRequest(), id: "r-9" };
    const closed = quickCloseAsDuplicate(
      draftRequest(),
      of,
      agent,
      owner,
      "repeats #9",
      NOW,
    );
    expect([closed.status, closed.duplicateOf, closed.transitions.at(-1)!.by])
      .toEqual(["duplicate", "r-9", "u-agent"]);
    const back = reopen(closed, owner, NOW);
    expect([back.status, back.duplicateOf]).toEqual(["draft", undefined]);
  });
});

const asker = (sourceRef: string, email: string | null = null): Requester => ({
  name: "Asker",
  email,
  sourceRef,
  note: "",
  addedBy: "u",
  addedAt: daysAgo(5),
});
const repeat = (number: number, of: string, more: Partial<Request> = {}) => ({
  number,
  request: {
    ...draftRequest(),
    id: `r-${number}`,
    title: `Repeat ${number}`,
    status: "duplicate" as const,
    duplicateOf: of,
    ...more,
  } as Request,
});

describe("the shortlist's asked count (#160)", () => {
  it("counts like find_similar: a chain of repeats, and their requesters once each by sourceRef or email", () => {
    const plan = planTriage(
      [
        draft(20, "Summarise failing CI runs nightly", {
          requesters: [asker("harvester:a", "pay@example.com")],
        }),
        repeat(21, "r-20", {
          requesters: [asker("slack:b", "pay@example.com"), asker("h:c")],
        }),
        repeat(22, "r-21"),
      ],
      owner.userId,
      { now: NOW },
    );
    // 2 sessions, Payments once (two sourceRefs, one email), h:c, and the
    // repeats #21 and #22, the second through the first.
    expect(plan.shortlist.map((s) => [s.number, s.asked])).toEqual([[20, 6]]);
  });
});

describe("the triage rules (#158)", () => {
  const step = (plan: ReturnType<typeof planTriage>, n: number) =>
    plan.actions.find((a) => a.number === n);

  it("doesn't age out a draft that a repeat was closed into", () => {
    const plan = planTriage(
      [
        draft(30, "Archive merged worktrees", { updatedAt: daysAgo(90) }),
        repeat(31, "r-30"),
      ],
      owner.userId,
      { now: NOW },
    );
    expect(step(plan, 30)).toBe(undefined);
  });

  it("closes a draft only into a request the owner can read", () => {
    const all = [
      {
        number: 1,
        request: {
          ...agreedRequest(),
          id: "r-1",
          title: "Scan git history for leaked secrets",
        },
      },
      draft(3, "Scan git history for secrets"),
    ];
    expect(step(planTriage(all, owner.userId, { now: NOW }), 3)?.of)
      .toEqual({ id: "r-1", number: 1 });
    const hidden = planTriage(all, owner.userId, {
      now: NOW,
      canRead: (r) => r.id !== "r-1",
    });
    expect(step(hidden, 3)).toBe(undefined);
    expect(hidden.shortlist.map((s) => s.number)).toEqual([3]);
  });

  it("clears no draft that someone was added as asking for, by any rule", () => {
    const who = { requesters: [asker("h:1")] };
    const plan = planTriage(
      [
        {
          number: 1,
          request: {
            ...agreedRequest(),
            id: "r-1",
            title: "Scan git history for leaked secrets",
          },
        },
        draft(40, "Recipe wanted: pwd", who),
        draft(41, "Check registry versions", {
          ...who,
          named: "@puddleworks/branch-check",
        }),
        draft(42, "Scan git history for secrets", who),
        draft(43, "Tidy stale branches"),
        draft(44, "Tidy stale branches", who),
      ],
      owner.userId,
      { now: NOW, published: ["@puddleworks/branch-check"] },
    );
    expect(plan.actions).toEqual([]);
    expect(plan.shortlist.map((s) => s.number).sort()).toEqual([
      40,
      41,
      42,
      43,
      44,
    ]);
  });

  it("ages out at exactly the day count, not a moment before", () => {
    const at = (ms: number) =>
      new Date(Date.parse(NOW) - 60 * 86_400_000 + ms).toISOString();
    const plan = planTriage(
      [
        draft(50, "Archive merged worktrees", { updatedAt: at(0) }),
        draft(51, "Export billing usage", { updatedAt: at(1) }),
      ],
      owner.userId,
      { now: NOW },
    );
    expect(step(plan, 50)?.step).toBe("withdraw");
    expect(step(plan, 51)).toBe(undefined);
  });

  it("withdraws only an exact published name, which may contain a dot", () => {
    const plan = planTriage(
      [
        draft(60, "Check registry versions", {
          named: "@puddleworks/branch-checker",
        }),
        draft(61, "Check registry versions twice", {
          named: "@puddleworks/branch-check.v2",
        }),
        draft(62, "Check pinned versions", {
          named: "@puddleworks/branch-check.v2",
        }),
      ],
      owner.userId,
      {
        now: NOW,
        published: [
          "@puddleworks/branch-check",
          "@puddleworks/branch-check.v2",
        ],
        sameScore: 1,
      },
    );
    expect(step(plan, 60)).toBe(undefined);
    expect(step(plan, 61)?.rule).toBe(
      "@puddleworks/branch-check.v2 is already published; improve it there",
    );
    expect(step(plan, 62)?.step).toBe("withdraw");
    const dotless = planTriage(
      [
        draft(63, "Check registry versions", {
          named: "@puddleworks/branch-check.v2",
        }),
      ],
      owner.userId,
      { now: NOW, published: ["@puddleworks/branch-check"] },
    );
    expect(step(dotless, 63)).toBe(undefined);
  });

  it("never closes a draft into an earlier draft that was already cleared", () => {
    const plan = planTriage(
      [
        draft(70, "Archive merged worktrees", { updatedAt: daysAgo(90) }),
        draft(71, "Archive merged worktrees"),
      ],
      owner.userId,
      { now: NOW },
    );
    expect(step(plan, 70)?.step).toBe("withdraw");
    expect(step(plan, 71)).toBe(undefined);
  });

  it("counts titles as repeats from 0.8 alike by default", () => {
    const a = "Scan git history for leaked secrets";
    const b = "Scan git history and report weekly totals";
    const score = titleSimilarity(b, a);
    expect(score >= 0.5 && score < 0.8).toBe(true);
    const all = [draft(80, a), draft(81, b)];
    expect(step(planTriage(all, owner.userId, { now: NOW }), 81)).toBe(
      undefined,
    );
    expect(
      step(planTriage(all, owner.userId, { now: NOW, sameScore: 0.5 }), 81)
        ?.of,
    ).toEqual({ id: "r-80", number: 80 });
  });

  it("suggests submitting from 5 asked, and ranks older first when asked and score tie", () => {
    const plan = planTriage(
      [
        draft(90, "Export billing usage", { sessions: 5 }),
        draft(91, "Rotate cloud tokens", { sessions: 4 }),
        draft(92, "Summarise CI runs", { sessions: 4, createdAt: daysAgo(30) }),
      ],
      owner.userId,
      { now: NOW },
    );
    expect(plan.shortlist.map((s) => [s.number, s.suggestion])).toEqual([
      [90, "submit"],
      [92, "leave"],
      [91, "leave"],
    ]);
  });

  it("clears at most maxClears drafts in one run, leaving the rest on the shortlist", () => {
    const all = [
      draft(100, "Recipe wanted: pwd"),
      draft(101, "Recipe wanted: ls"),
      draft(102, "Recipe wanted: cd"),
    ];
    expect(planTriage(all, owner.userId, { now: NOW }).actions).toHaveLength(3);
    const capped = planTriage(all, owner.userId, { now: NOW, maxClears: 2 });
    expect(capped.actions.map((a) => a.number)).toEqual([100, 101]);
    expect(capped.shortlist.map((s) => s.number)).toEqual([102]);
    expect(capped.remaining).toBe(1);
  });
});

describe("the owner's message (#158)", () => {
  const plan = planTriage(
    [
      draft(110, "Recipe wanted: pwd"),
      draft(111, "Recipe wanted: ls"),
    ],
    owner.userId,
    { now: NOW, spotChecks: 0 },
  );

  it("says what was cleared when applied, and what would be otherwise", () => {
    const applied = triageMessage(plan, true);
    expect(applied).toContain("2 cleared by rule");
    expect(applied).toContain("Cleared by Quick Agree:");
    const planned = triageMessage(plan, false);
    expect(planned).toContain("2 to clear by rule");
    expect(planned).toContain("Would clear (not applied):");
    expect(planned).not.toContain("Cleared by Quick Agree:");
  });

  it("lists a step Capture refused apart from the cleared ones, with why", () => {
    const text = triageMessage(plan, true, [
      { id: "r-111", reason: "It changed since the plan." },
    ]);
    expect(text).toContain("1 cleared by rule, 1 refused");
    const [cleared, refused] = text.split("Refused by Capture:");
    expect(cleared).toContain("#110 Recipe wanted: pwd: withdrawn");
    expect(cleared).not.toContain("#111");
    expect(refused).toContain(
      "#111 Recipe wanted: ls: not withdrawn. It changed since the plan.",
    );
  });
});
