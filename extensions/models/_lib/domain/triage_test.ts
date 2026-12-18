// The weekly triage clears the owner's drafts by Mark's rules and ranks the
// rest; it never touches anyone else's.
import { describe, expect, it } from "./test_bdd.ts";
import {
  planTriage,
  quickCloseAsDuplicate,
  reopen,
  type Request,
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
