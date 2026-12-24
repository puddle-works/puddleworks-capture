// What the methods write and what the viewer is sent.
import { describe, expect, it } from "../domain/test_bdd.ts";
import {
  postMessage,
  recordBuildResult,
  removeParticipant,
} from "../domain/index.ts";
import {
  agreedRequest,
  builder,
  buildResult,
  draftRequest,
  owner,
  releasingResult,
  routerTested,
  stranger,
  T2,
} from "../domain/test_fixtures.ts";
import type { Stored } from "./ports.ts";
import {
  toRequestView,
  toSummary,
  toWebRequest,
  toWebSummary,
} from "./views.ts";

function stored(request = agreedRequest()): Stored {
  return {
    request,
    version: 3,
    idempotencyKeys: [{ userId: owner.userId, key: "k" }],
    before: null,
    legacy: null,
    number: 7,
  };
}

describe("method views", () => {
  it("summarise a request for the person asking, as the Capture API did", () => {
    expect(toSummary(stored(), builder)).toEqual({
      id: "r-1",
      number: 7,
      title: "Stock counts",
      status: "agreed",
      agreedVersion: 1,
      agreedAt: T2,
      outcomeOwner: { userId: owner.userId, name: owner.name },
      yourRole: "builder",
      openQuestionCount: 0,
      createdAt: "2026-10-22T09:00:00.000Z",
      updatedAt: T2,
    });
    expect(toSummary(stored(), stranger).yourRole).toBe(null);
  });

  it("show a request with what the person may do now and the specification's ETag", () => {
    const view = toRequestView(stored(), owner);
    expect(view).toMatchObject({
      initialDescription: "We count stock every Friday.",
      specification: { version: 1, status: "agreed" },
      agreedVersion: 1,
      specificationEtag: `"v1-agreed-${T2}"`,
    });
    expect(view.allowedActions).toContain("revise");
    expect(view.participants).toHaveLength(2);
  });
});

describe("viewer views", () => {
  it("summarise every request without anyone's point of view", () => {
    expect(toWebSummary(stored())).toEqual({
      id: "r-1",
      number: 7,
      title: "Stock counts",
      status: "agreed",
      outcomeOwner: { userId: owner.userId, name: owner.name },
      participantCount: 2,
      openQuestionCount: 0,
      specificationVersion: 1,
      imported: false,
      duplicateOf: null,
      duplicates: [],
      requesters: [],
      createdAt: "2026-10-22T09:00:00.000Z",
      updatedAt: T2,
    });
  });

  it("count the requesters of a repeat closed into a request on that request", () => {
    const q = (sourceRef: string) => ({
      name: sourceRef,
      email: null,
      sourceRef,
      note: "",
      addedBy: owner.userId,
      addedAt: T2,
    });
    const target = stored();
    const repeat = {
      ...stored(),
      number: 8,
      request: {
        ...target.request,
        id: "r-2",
        status: "duplicate" as const,
        duplicateOf: "r-1",
        requesters: [q("h:a"), q("h:b")],
      },
    };
    const own = {
      ...target,
      request: { ...target.request, requesters: [q("h:a")] },
    };
    expect(
      toWebSummary(own, [own, repeat]).requesters.map((r) => r.sourceRef),
    ).toEqual(["h:a", "h:b"]);
  });

  it("show the whole request with names in place of ids, and no idempotency keys", () => {
    const view = toWebRequest(stored());
    expect(view.specifications[0]).toMatchObject({
      version: 1,
      status: "agreed",
      problems: [],
    });
    expect(view.agreements[0]).toMatchObject({
      agreedBy: { userId: owner.userId, name: owner.name },
    });
    expect(view.transitions.map((t) => t.byName)).toEqual([
      owner.name,
      builder.name,
      owner.name,
    ]);
    expect("idempotencyKeys" in view).toBe(false);
    expect(view.before).toBe(null);
  });

  it("show the requested phrase, and hold the spec's problems to it", () => {
    const phrase = "what needs counting this week";
    const view = toWebRequest(
      stored({ ...agreedRequest(), requestedPhrase: phrase }),
    );
    expect(view.requestedPhrase).toBe(phrase);
    expect(view.specifications[0].problems).toContain(
      `No acceptance criterion names the requested phrase "${phrase}".`,
    );
    expect(toWebRequest(stored()).requestedPhrase).toBe(null);
    expect(
      toRequestView(
        stored({ ...agreedRequest(), requestedPhrase: phrase }),
        owner,
      )
        .requestedPhrase,
    ).toBe(phrase);
  });

  it("give a request saved before numbers no number", () => {
    expect(toWebSummary({ ...stored(), number: null }).number).toBe(null);
  });

  it("name someone who has since left as a former participant", () => {
    const left = removeParticipant(agreedRequest(), owner, builder.userId, T2);
    const view = toWebRequest(stored(left));
    expect(view.specifications[0].createdByName).toBe("Former participant");
  });

  it("count open questions and mark an imported request", () => {
    const asked = postMessage(
      { ...draftRequest(), status: "discussing" },
      owner,
      { id: "m-1", kind: "question", body: "Which stockroom?" },
      T2,
    );
    const summary = toWebSummary({
      ...stored(asked),
      before: { name: "Old", state: "triaged", transitions: [] },
    });
    expect(summary).toMatchObject({
      openQuestionCount: 1,
      imported: true,
      specificationVersion: null,
    });
  });
});

describe("duplicates on the page", () => {
  it("count and link the requests closed as repeats, and name the one repeated", () => {
    const target = stored();
    const repeat = (id: string, n: number, createdAt: string): Stored => ({
      ...stored({
        ...draftRequest(),
        id,
        createdAt,
        status: "duplicate",
        duplicateOf: "r-1",
      }),
      number: n,
    });
    const later = repeat("r-9", 9, "2026-10-25T09:00:00.000Z");
    const earlier = repeat("r-8", 8, "2026-10-24T09:00:00.000Z");
    // Withdrawn after pointing at it no longer counts.
    const withdrawn = {
      ...repeat("r-5", 5, T2),
      request: {
        ...repeat("r-5", 5, T2).request,
        status: "withdrawn" as const,
      },
    };
    const all = [target, later, earlier, withdrawn];
    expect(toWebSummary(target, all).duplicates).toEqual([
      { id: "r-8", number: 8, title: "Stock counts" },
      { id: "r-9", number: 9, title: "Stock counts" },
    ]);
    expect(toWebRequest(later, all).duplicateOf).toEqual({
      id: "r-1",
      number: 7,
      title: "Stock counts",
    });
  });

  it("count a repeat of a repeat on the request at the end of the chain (#160)", () => {
    const target = stored();
    const repeat = (id: string, n: number, of: string, at: string): Stored => ({
      ...stored({
        ...draftRequest(),
        id,
        createdAt: at,
        status: "duplicate",
        duplicateOf: of,
      }),
      number: n,
    });
    const direct = repeat("r-8", 8, "r-1", "2026-10-24T09:00:00.000Z");
    const second = repeat("r-9", 9, "r-8", "2026-10-25T09:00:00.000Z");
    const all = [target, direct, second];
    expect(toWebSummary(target, all).duplicates).toEqual([
      { id: "r-8", number: 8, title: "Stock counts" },
      { id: "r-9", number: 9, title: "Stock counts" },
    ]);
    expect(toWebSummary(direct, all).duplicates).toEqual([]);
  });
});

describe("build results on the page", () => {
  it("link a released request to its source and its registry page", () => {
    let r = recordBuildResult(agreedRequest(), builder, buildResult(), T2);
    r = routerTested(recordBuildResult(r, builder, releasingResult(), T2));
    const view = toWebRequest(stored(r));
    expect(view.status).toBe("released");
    expect(view.build).toMatchObject({
      specVersion: 1,
      recordedByName: builder.name,
      registryUrl: "https://swamp-club.com/extensions/@example/stock-counts",
      result: {
        repository: "https://github.com/example/stock-counts",
        pullRequest: "https://github.com/example/stock-counts/pull/1",
        published: { version: "2026.10.23.1", visibility: "public" },
      },
      examples: [{
        phrase: "what should I order this week",
        outcome: "passed",
        routerTest: { outcome: "answered", note: null },
      }],
      releaseProblems: [],
    });
    expect(view.buildResults.map((b) => b.registryUrl)).toEqual([
      null,
      "https://swamp-club.com/extensions/@example/stock-counts",
    ]);
  });

  it("say why a published build isn't released", () => {
    const r = recordBuildResult(
      agreedRequest(),
      builder,
      releasingResult({ examples: [] }),
      T2,
    );
    expect(toWebRequest(stored(r)).build?.releaseProblems).toEqual([
      'The example "what should I order this week" wasn\'t reported.',
      'The example "what should I order this week" hasn\'t been sent through puddlerouter with version 2026.10.23.1.',
    ]);
  });

  it("show no build before one is recorded", () => {
    const view = toWebRequest(stored());
    expect(view.build).toBe(null);
    expect(view.buildResults).toEqual([]);
  });
});
