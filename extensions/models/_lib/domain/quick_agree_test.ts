// Quick Agree: an agent takes the outcome owner's steps for them, within the
// limits the owner sets, and each step shows as the agent's, for the owner.
import { describe, expect, it } from "./test_bdd.ts";
import {
  type Person,
  quickAgree,
  type QuickAgreeLimits,
  quickSubmit,
  quickWithdraw,
  reopen,
  type Request,
} from "./index.ts";
import {
  builder,
  draftRequest,
  owner,
  readyRequest,
  T0,
  T1,
  T2,
} from "./test_fixtures.ts";

const agent: Person = {
  userId: "u-agent",
  name: "Quick Agree",
  email: "agent@example.com",
  isBuilder: false,
  actsFor: owner.email,
};
const limits: QuickAgreeLimits = {
  maxRisk: "medium",
  perWeek: 100,
  pauseAt: 50,
};
const counts = { agreedThisWeek: 0, waiting: 0 };
const agreement = { version: 1, specHash: "hash-v1" };

/** readyRequest at `risk`, with a reviewer's verdict on version 1. */
function reviewed(risk: "low" | "medium" | "high", verdict = "ready"): Request {
  const r = readyRequest();
  return {
    ...r,
    specifications: r.specifications.map((s) => ({
      ...s,
      content: { ...s.content, risk, complexity: "small" },
    })),
    participants: [...r.participants, {
      userId: "u-rev",
      name: "Rev",
      email: "rev@example.com",
      role: "reviewer",
      invitedBy: owner.userId,
      joinedAt: T2,
    }],
    messages: [...r.messages, {
      id: "m-rev",
      authorId: "u-rev",
      authorName: "Rev",
      kind: "decision",
      body: `Review of version 1: ${verdict}. Fine.`,
      createdAt: T2,
      resolvedAt: null,
      resolvedBy: null,
      resolutionMessageId: null,
    }],
  };
}

const refused = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as Error).message;
  }
  return "";
};

describe("Quick Agree", () => {
  it("agrees a medium-risk reviewed spec for the owner, recorded as the agent's", () => {
    const r = quickAgree(
      reviewed("medium"),
      agent,
      owner,
      agreement,
      limits,
      counts,
      "6 sessions",
      T2,
    );
    expect(r.status).toBe("agreed");
    expect(r.transitions.at(-1)).toMatchObject({
      action: "agree",
      by: "u-agent",
      note: "Quick Agree: 6 sessions",
      onBehalf: { of: owner.userId, agentName: "Quick Agree" },
    });
    expect(r.agreements.at(-1)!.agreedBy).toBe(owner.userId);
  });

  it("refuses high risk, an unreviewed or sent-back spec, and a spec that doesn't say its risk", () => {
    const go = (r: Request) =>
      refused(() =>
        quickAgree(r, agent, owner, agreement, limits, counts, "x", T2)
      );
    expect(go(reviewed("high"))).toMatch(/high risk/);
    expect(go(reviewed("low", "major revision"))).toMatch(
      /No reviewer has passed/,
    );
    expect(go(readyRequest())).toMatch(/doesn't say how risky/);
    expect(go(reviewed("low", "minor revision"))).toBe("");
  });

  it("counts only a verdict by someone else on the reviewers' list, posted after the version was proposed (#155)", () => {
    const go = (r: Request) =>
      refused(() =>
        quickAgree(r, agent, owner, agreement, limits, counts, "x", T2)
      );
    const good = reviewed("low");
    expect(go(good)).toBe("");
    const verdict = good.messages.at(-1)!;
    const rest = good.messages.slice(0, -1);
    // (a) The agent, invited as a reviewer, records its own verdict.
    const byAgent: Request = {
      ...good,
      participants: [...good.participants, {
        userId: agent.userId,
        name: agent.name,
        email: agent.email,
        role: "reviewer",
        invitedBy: owner.userId,
        joinedAt: T2,
      }],
      messages: [...rest, {
        ...verdict,
        authorId: agent.userId,
        authorName: agent.name,
      }],
    };
    expect(go(byAgent)).toMatch(/No reviewer has passed/);
    // (b) Posted before version 1 was proposed (at T1).
    const early: Request = {
      ...good,
      messages: [...rest, { ...verdict, createdAt: T0 }],
    };
    expect(go(early)).toMatch(/No reviewer has passed/);
    // At the moment it was proposed counts.
    expect(go({ ...good, messages: [...rest, { ...verdict, createdAt: T1 }] }))
      .toBe("");
    // Someone who isn't a reviewer, such as the builder.
    const byBuilder: Request = {
      ...good,
      messages: [...rest, {
        ...verdict,
        authorId: builder.userId,
        authorName: builder.name,
      }],
    };
    expect(go(byBuilder)).toMatch(/No reviewer has passed/);
    // A verdict on another version.
    const other: Request = {
      ...good,
      messages: [...rest, {
        ...verdict,
        body: "Review of version 2: ready. Fine.",
      }],
    };
    expect(go(other)).toMatch(/No reviewer has passed/);
  });

  it("refuses a stand-in agent, and an owner who doesn't own the request (#155)", () => {
    expect(
      refused(() =>
        quickSubmit(
          draftRequest(),
          { ...agent, standIn: "requester" },
          owner,
          "x",
          T2,
        )
      ),
    ).toMatch(/stand-in agent/);
    const notOwner = { ...builder, email: "b@example.com" };
    expect(
      refused(() =>
        quickSubmit(
          draftRequest(),
          { ...agent, actsFor: notOwner.email },
          notOwner,
          "x",
          T2,
        )
      ),
    ).toMatch(/isn't the outcome owner/);
  });

  it("stops at the weekly limit, and pauses at 50 waiting but not at 49", () => {
    const go = (c: typeof counts) =>
      refused(() =>
        quickAgree(reviewed("low"), agent, owner, agreement, limits, c, "x", T2)
      );
    expect(go({ agreedThisWeek: 100, waiting: 0 })).toMatch(/limit of 100/);
    expect(go({ agreedThisWeek: 99, waiting: 49 })).toBe("");
    expect(go({ agreedThisWeek: 0, waiting: 50 })).toMatch(/paused: 50 agreed/);
    expect(go({ agreedThisWeek: 0, waiting: 0 }) === "").toBe(true);
    const off = refused(() =>
      quickAgree(
        reviewed("low"),
        agent,
        owner,
        agreement,
        { ...limits, maxRisk: "off" },
        counts,
        "x",
        T2,
      )
    );
    expect(off).toMatch(/Quick Agree is off/);
  });

  it("refuses an agent that doesn't act for this owner, and a missing rule", () => {
    const other = { ...agent, actsFor: "someone@example.com" };
    expect(refused(() => quickSubmit(draftRequest(), other, owner, "x", T2)))
      .toMatch(/doesn't act for/);
    expect(refused(() => quickSubmit(draftRequest(), agent, owner, " ", T2)))
      .toMatch(/which rule/);
  });

  it("reopens its own withdrawal to the step it was at, but not one the owner made", () => {
    const submitted = quickSubmit(draftRequest(), agent, owner, "strong", T2);
    expect(submitted.status).toBe("discussing");
    const gone = quickWithdraw(submitted, agent, owner, "repeat of #12", T2);
    expect([gone.status, gone.closedReason]).toEqual([
      "withdrawn",
      "Quick Agree: repeat of #12",
    ]);
    const back = reopen(gone, owner, T2);
    expect([back.status, back.closedReason, back.transitions.at(-1)!.action])
      .toEqual(["discussing", null, "reopen"]);
    expect(reopen(gone, agent, T2).status).toBe("discussing");
    // The agent reopens only while it still acts for the owner, and isn't a
    // stand-in (F5).
    for (
      const was of [
        { ...agent, actsFor: undefined },
        { ...agent, actsFor: "someone@example.com" },
        { ...agent, standIn: "requester" as const },
      ]
    ) {
      expect(refused(() => reopen(gone, was, T2))).toMatch(
        /Only the outcome owner/,
      );
    }
    // A second agent acting for the same owner can't undo the first one's
    // withdrawal (N3).
    const second = { ...agent, userId: "u-agent-2", name: "Second agent" };
    expect(refused(() => reopen(gone, second, T2))).toMatch(
      /Only the outcome owner/,
    );
    const stranger = { ...agent, userId: "u-x", actsFor: undefined };
    expect(refused(() => reopen(gone, stranger, T2))).toMatch(
      /Only the outcome owner/,
    );
    const byOwner = {
      ...back,
      status: "withdrawn" as const,
      transitions: [...back.transitions, {
        from: "discussing" as const,
        to: "withdrawn" as const,
        action: "withdraw",
        by: owner.userId,
        at: T2,
        note: null,
      }],
    };
    expect(refused(() => reopen(byOwner, owner, T2))).toMatch(
      /Only a request Quick Agree withdrew/,
    );
  });
});
