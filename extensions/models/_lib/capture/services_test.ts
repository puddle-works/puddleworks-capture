// The use cases against an in-memory store: who may do what, by email, and
// what each one saves.
import { describe, expect, it } from "../domain/test_bdd.ts";
import {
  DomainError,
  type QuickAgreeLimits,
  specHashInput,
} from "../domain/index.ts";
import { goodSpec, releasingResult } from "../domain/test_fixtures.ts";
import { MemoryStore } from "./memory_store.ts";
import { createServices, sha256 } from "./services.ts";
import type { Snapshot } from "./snapshot.ts";

const OLIVE = "olive@example.com";
const BEA = "bea@example.com";
const CAL = "cal@example.com";

async function setup(newSpecKind?: "recipe" | "app") {
  const store = new MemoryStore();
  let n = 0;
  const services = createServices({
    store,
    clock: () => "2026-10-22T09:00:00.000Z",
    newId: () => `id-${++n}`,
    appUrl: "http://127.0.0.1:3002",
    newSpecKind,
  });
  await services.addPerson({
    email: OLIVE,
    name: "Olive Owner",
    builder: false,
  });
  await services.addPerson({ email: BEA, name: "Bea Builder", builder: true });
  await services.addPerson({
    email: CAL,
    name: "Cal Colleague",
    builder: false,
  });
  return { store, services };
}

const draft = {
  title: "Stock counts",
  initialDescription: "We count stock every Friday.",
};

describe("people", () => {
  it("keeps emails in lower case and refuses a second person with the same one", async () => {
    const { services } = await setup();
    const person = await services.addPerson({
      email: "Dan@Example.com",
      name: "Dan",
      builder: false,
    });
    expect(person.email).toBe("dan@example.com");
    await expect.rejects(
      services.addPerson({
        email: "dan@example.com",
        name: "Dan again",
        builder: false,
      }),
      DomainError,
    );
  });

  it("changes a person's name and whether they build", async () => {
    const { services } = await setup();
    const person = await services.updatePerson({ email: CAL, builder: true });
    expect(person).toMatchObject({ name: "Cal Colleague", isBuilder: true });
  });

  it("refuses someone who isn't in the people list, and says how to add them", async () => {
    const { services } = await setup();
    await expect.rejects(
      services.create("nobody@example.com", draft),
      expect.objectContaining({
        code: "not_found",
        message: expect.stringContaining("add_person"),
      }),
    );
  });
});

describe("requests", () => {
  it("creates a draft owned by the person named", async () => {
    const { services } = await setup();
    const { stored } = await services.create(OLIVE, draft);
    expect(stored.request).toMatchObject({
      status: "draft",
      title: "Stock counts",
    });
    expect(stored.request.participants[0]).toMatchObject({
      email: OLIVE,
      role: "outcome_owner",
    });
    expect(stored.version).toBe(1);
  });

  it("gives back the same request for the same idempotency key, without saving again", async () => {
    const { store, services } = await setup();
    const first = await services.create(OLIVE, draft, "turn-1");
    const saves = store.saves;
    const again = await services.create(
      OLIVE,
      { ...draft, title: "Different" },
      "turn-1",
    );
    expect(again.created).toBe(false);
    expect(again.stored.request.id).toBe(first.stored.request.id);
    expect(store.saves).toBe(saves);
    // Another person's key is their own.
    const theirs = await services.create(CAL, draft, "turn-1");
    expect(theirs.stored.request.id === first.stored.request.id).toBe(false);
  });

  it("hides a request from someone who isn't on it", async () => {
    const { services } = await setup();
    const { stored } = await services.create(OLIVE, draft);
    await expect.rejects(
      services.get(CAL, stored.request.id),
      expect.objectContaining({ code: "not_found" }),
    );
  });

  it("lists mine, and the open ones a builder could join", async () => {
    const { services } = await setup();
    const { stored } = await services.create(OLIVE, draft);
    await services.create(OLIVE, { ...draft, title: "Rota" });
    expect((await services.list(OLIVE, { scope: "mine", max: 10 })).items)
      .toHaveLength(2);
    expect((await services.list(BEA, { scope: "available", max: 10 })).items)
      .toHaveLength(0);
    await services.submit(OLIVE, stored.request.id);
    const available = await services.list(BEA, { scope: "available", max: 10 });
    expect(available.items.map((s) => s.request.id)).toEqual([
      stored.request.id,
    ]);
    const truncated = await services.list(OLIVE, { scope: "mine", max: 1 });
    expect(truncated).toMatchObject({ truncated: true });
    await expect.rejects(
      services.list(CAL, { scope: "available", max: 10 }),
      expect.objectContaining({ code: "not_allowed" }),
    );
  });

  it("filters a list by status", async () => {
    const { services } = await setup();
    const { stored } = await services.create(OLIVE, draft);
    await services.create(OLIVE, { ...draft, title: "Rota" });
    await services.submit(OLIVE, stored.request.id);
    const discussing = await services.list(OLIVE, {
      scope: "mine",
      status: "discussing",
      max: 10,
    });
    expect(discussing.items.map((s) => s.request.id)).toEqual([
      stored.request.id,
    ]);
  });

  it("lists the most recently updated first, whenever each was made", async () => {
    // The status recipes show "the latest N" by this order alone.
    const store = new MemoryStore();
    let n = 0;
    let now = "2026-10-22T09:00:00.000Z";
    const services = createServices({
      store,
      clock: () => now,
      newId: () => `id-${++n}`,
      appUrl: "http://127.0.0.1:3002",
    });
    await services.addPerson({
      email: OLIVE,
      name: "Olive Owner",
      builder: false,
    });
    // Made A, B, C, in that order; then changed C, A, B. Newest change
    // first is B, A, C: neither the order they were made or stored in, nor
    // its reverse, nor any order of their ids.
    const made = [];
    for (const [i, title] of ["A", "B", "C"].entries()) {
      now = `2026-10-22T0${i + 1}:00:00.000Z`;
      made.push((await services.create(OLIVE, { ...draft, title })).stored);
    }
    const [a, b, c] = made.map((s) => s.request.id);
    for (const [i, id] of [c, a, b].entries()) {
      now = `2026-10-22T1${i + 1}:00:00.000Z`;
      await services.submit(OLIVE, id);
    }
    const listed = await services.list(OLIVE, {
      scope: "mine",
      status: "discussing",
      max: 10,
    });
    expect(listed.items.map((s) => s.request.id)).toEqual([b, a, c]);
    expect(listed.items.map((s) => s.request.updatedAt)).toEqual([
      "2026-10-22T13:00:00.000Z",
      "2026-10-22T12:00:00.000Z",
      "2026-10-22T11:00:00.000Z",
    ]);
  });

  it("goes from draft to agreed, and agreeing gives the outcome spec export gives", async () => {
    const { services } = await setup();
    const { stored } = await services.create(OLIVE, draft);
    const id = stored.request.id;
    await services.submit(OLIVE, id);
    await services.join(BEA, id);
    await services.editSpecification(BEA, id, {
      content: goodSpec,
      basedOnMessageIds: [],
    }, null);
    await services.propose(BEA, id);
    const agreed = await services.agree(OLIVE, id, 1);
    expect(agreed.stored.request.status).toBe("agreed");
    const agreement = agreed.stored.request.agreements[0];
    expect(agreement.specHash).toMatch(/^[0-9a-f]{64}$/);
    expect(agreed.document).toMatchObject({
      format: "puddleworks.dev/outcome-spec/v1",
      request: { id, url: `http://127.0.0.1:3002/requests/${id}` },
      exportedAt: agreement.agreedAt,
    });
    const { stored: exported, document } = await services.export(
      BEA,
      id,
      "outcome-spec/v1+json",
    );
    expect(exported.request.status).toBe("agreed");
    expect(exported.request.exports).toHaveLength(1);
    expect(document).toEqual(agreed.document);
    const markdown = await services.export(BEA, id, "markdown");
    expect(typeof markdown.document).toBe("string");
  });

  it("counts each saved change as a new version", async () => {
    const { services } = await setup();
    const { stored } = await services.create(OLIVE, draft);
    const submitted = await services.submit(OLIVE, stored.request.id);
    expect(submitted.version).toBe(2);
  });

  it("refuses a specification edit made against an older one", async () => {
    const { services } = await setup();
    const { stored } = await services.create(OLIVE, draft);
    const id = stored.request.id;
    await services.submit(OLIVE, id);
    await services.join(BEA, id);
    await services.editSpecification(BEA, id, {
      content: goodSpec,
      basedOnMessageIds: [],
    }, '"none"');
    await expect.rejects(
      services.editSpecification(BEA, id, {
        content: goodSpec,
        basedOnMessageIds: [],
      }, '"none"'),
      expect.objectContaining({
        code: "invalid_state",
        message: expect.stringContaining("has changed"),
      }),
    );
  });

  it("invites by email and removes by email", async () => {
    const { services } = await setup();
    const { stored } = await services.create(OLIVE, draft);
    const id = stored.request.id;
    await services.submit(OLIVE, id);
    const { participant } = await services.invite(OLIVE, id, {
      email: "CAL@example.com",
      role: "observer",
    });
    expect(participant).toMatchObject({ email: CAL, role: "observer" });
    expect((await services.get(CAL, id)).request.id).toBe(id);
    await services.removeParticipant(OLIVE, id, CAL);
    await expect.rejects(
      services.get(CAL, id),
      expect.objectContaining({ code: "not_found" }),
    );
    await expect.rejects(
      services.invite(OLIVE, id, {
        email: "nobody@example.com",
        role: "observer",
      }),
      expect.objectContaining({
        code: "not_found",
        message: expect.stringContaining("add_person"),
      }),
    );
  });

  it("posts a question and resolves it", async () => {
    const { services } = await setup();
    const { stored } = await services.create(OLIVE, draft);
    const id = stored.request.id;
    await services.submit(OLIVE, id);
    const { message } = await services.postMessage(OLIVE, id, {
      kind: "question",
      body: "Which stockroom?",
    });
    const { message: resolved } = await services.resolveQuestion(
      OLIVE,
      id,
      message.id,
      null,
    );
    expect(resolved.resolvedAt).toBe("2026-10-22T09:00:00.000Z");
  });
});

describe("the kind a new spec starts as (#131)", () => {
  // What a tracker's builder writes on the command line: no kind, no recipe.
  const { recipe: _, ...requirements } = goodSpec;

  async function proposeRequirements(newSpecKind?: "recipe" | "app") {
    const { services } = await setup(newSpecKind);
    const { stored } = await services.create(OLIVE, draft);
    const id = stored.request.id;
    await services.submit(OLIVE, id);
    await services.join(BEA, id);
    await services.editSpecification(BEA, id, {
      content: requirements,
      basedOnMessageIds: [],
    }, null);
    return { services, id, propose: () => services.propose(BEA, id) };
  }

  it("is a recipe unless set, so a spec with no recipe can't be proposed", async () => {
    const { services } = await setup();
    const { stored } = await services.create(OLIVE, draft);
    expect(stored.request.specifications).toEqual([]);
    const { propose } = await proposeRequirements();
    await expect.rejects(
      propose(),
      expect.objectContaining({
        message: expect.stringContaining("The recipe has no examples"),
      }),
    );
  });

  it("set to app, a request is proposed and agreed on its acceptance criteria alone", async () => {
    const { services, id, propose } = await proposeRequirements("app");
    await propose();
    const agreed = await services.agree(OLIVE, id, 1);
    expect(agreed.stored.request.status).toBe("agreed");
    expect(agreed.document).toMatchObject({
      specification: { kind: "app" },
    });
    expect("recipe" in agreed.stored.request.specifications[0].content)
      .toBe(false);
  });

  it("set to app, a request raised with a phrase still starts as a recipe", async () => {
    const { services } = await setup("app");
    const { stored } = await services.create(OLIVE, {
      ...draft,
      phrase: "what should I order this week",
    });
    const content = stored.request.specifications[0].content;
    expect(content.kind).toBe(undefined);
    expect(content.recipe?.examples).toEqual([{
      phrase: "what should I order this week",
      answer: "",
    }]);
  });

  it("set to app, keeps the extensions given in the recipe block", async () => {
    const { services } = await setup("app");
    const { stored } = await services.create(OLIVE, {
      ...draft,
      candidateExtensions: ["@example/stock"],
    });
    expect(stored.request.specifications[0].content).toMatchObject({
      kind: "app",
      recipe: { examples: [], candidateExtensions: ["@example/stock"] },
    });
  });
});

describe("duplicates", () => {
  it("lets a builder close someone else's draft as a repeat, by number", async () => {
    const { services } = await setup();
    const first = await services.create(OLIVE, draft);
    await services.submit(OLIVE, first.stored.request.id);
    const again = await services.create(CAL, draft);
    const closed = await services.closeAsDuplicate(BEA, "#2", "1");
    expect(closed.request).toMatchObject({
      id: again.stored.request.id,
      status: "duplicate",
      duplicateOf: first.stored.request.id,
    });
    expect(closed.version).toBe(2);
  });

  it("refuses someone neither its owner nor a builder, as if it were missing", async () => {
    const { services } = await setup();
    await services.create(OLIVE, draft);
    await services.create(OLIVE, draft);
    await expect.rejects(
      services.closeAsDuplicate(CAL, "#2", "#1"),
      expect.objectContaining({ code: "not_found" }),
    );
  });
});

describe("similar requests and their requesters", () => {
  const secrets = {
    title: "Scan git history for leaked secrets",
    initialDescription: "Find tokens committed by mistake.",
  };

  it("finds a request asked in other words, and counts a repeat for the one it repeats", async () => {
    const { services } = await setup();
    const first = await services.create(OLIVE, secrets);
    await services.submit(OLIVE, first.stored.request.id);
    await services.create(CAL, { ...secrets, title: "Leaked secrets in git" });
    await services.closeAsDuplicate(BEA, "#2", "#1");
    // Shares only "git" with both: not enough.
    await services.create(OLIVE, { ...draft, title: "Tidy git branches" });

    const { matches: found, searchedAt, searchedBy } = await services.similar(
      BEA,
      "Secrets leaked into our git history",
      {},
    );
    // The services' clock and the person acting (#151).
    expect([searchedAt, searchedBy]).toEqual(["2026-10-22T09:00:00.000Z", BEA]);
    expect(found.map((f) => [f.number, f.status, f.askedBy, f.score]))
      .toEqual([[1, "discussing", 2, 1]]);
  });

  it("matches a request logged with the same sourceRef whatever its words", async () => {
    const { services } = await setup();
    await services.create(OLIVE, draft, "harvester:stock");
    const { matches: found } = await services.similar(BEA, "Weekly inventory", {
      sourceRef: "harvester:stock",
    });
    expect(found.map((f) => [f.number, f.score])).toEqual([[1, 1]]);
  });

  it("shows a builder every draft, and anyone else only what they can read", async () => {
    const { services } = await setup();
    await services.create(OLIVE, secrets);
    expect((await services.similar(CAL, secrets.title, {})).matches).toEqual(
      [],
    );
    expect((await services.similar(BEA, secrets.title, {})).matches)
      .toHaveLength(1);
  });

  it("adds a requester once per sourceRef or email, and counts them as asking", async () => {
    const { services } = await setup();
    await services.create(OLIVE, secrets);
    const added = await services.addRequester(BEA, "#1", {
      name: "Payments team",
      email: "Pay@Example.com",
      sourceRef: "harvester:secrets-in-history",
      note: "We grep by hand before each release.",
    });
    expect([added.stored.version, added.changed]).toEqual([2, true]);
    expect(added.stored.request.requesters).toHaveLength(1);
    expect(added.stored.request.requesters![0]).toMatchObject({
      name: "Payments team",
      email: "pay@example.com",
      sourceRef: "harvester:secrets-in-history",
    });
    const sameRef = await services.addRequester(BEA, "#1", {
      name: "Payments",
      sourceRef: "harvester:secrets-in-history",
    });
    const sameEmail = await services.addRequester(BEA, "#1", {
      name: "Payments",
      email: "pay@example.com",
      sourceRef: "slack:123",
    });
    expect([sameRef.stored.version, sameEmail.stored.version]).toEqual([2, 2]);
    expect([sameRef.changed, sameEmail.changed]).toEqual([false, false]);
    expect((await services.similar(BEA, secrets.title, {})).matches[0].askedBy)
      .toBe(2);
  });

  it("still finds and counts a requester once their request is closed as a repeat of another", async () => {
    const { services } = await setup();
    await services.create(OLIVE, secrets);
    await services.create(OLIVE, { ...draft, title: "Find leaked tokens" });
    const ref = "harvester:secrets-in-history";
    await services.addRequester(BEA, "#1", {
      name: "Payments",
      sourceRef: ref,
    });
    await services.addRequester(BEA, "#2", {
      name: "Payments",
      sourceRef: ref,
    });
    await services.addRequester(BEA, "#2", { name: "Data", sourceRef: "h:2" });
    await services.closeAsDuplicate(BEA, "#1", "#2");
    // Matched by the requester's sourceRef, whatever the words: #2, which #1
    // repeats. Asked by #2's owner, #1, Payments once and Data.
    const { matches: found } = await services.similar(BEA, "Weekly inventory", {
      sourceRef: ref,
    });
    expect(found.map((f) => [f.number, f.score, f.askedBy])).toEqual([
      [2, 1, 4],
    ]);
  });

  it("counts a requester through a chain of repeats on the request at its end", async () => {
    const { services } = await setup();
    await services.create(OLIVE, secrets);
    await services.create(OLIVE, { ...draft, title: "Find leaked tokens" });
    await services.create(OLIVE, { ...draft, title: "Weekly token audit" });
    const ref = "harvester:secrets-in-history";
    await services.addRequester(BEA, "#1", {
      name: "Payments",
      sourceRef: ref,
    });
    await services.closeAsDuplicate(BEA, "#1", "#2");
    await services.closeAsDuplicate(BEA, "#2", "#3");
    // #3's owner, the repeats #1 and #2, and Payments.
    const { matches: found } = await services.similar(
      BEA,
      "Something else entirely",
      { sourceRef: ref },
    );
    expect(found.map((f) => [f.number, f.score, f.askedBy])).toEqual([
      [3, 1, 4],
    ]);
  });

  it("finds a non-builder's repeat of a request they can't read, without naming that request (#160)", async () => {
    const { services } = await setup();
    await services.create(OLIVE, secrets);
    await services.create(CAL, { ...secrets, title: "Leaked secrets in git" });
    await services.closeAsDuplicate(BEA, "#2", "#1");
    const { matches: found } = await services.similar(CAL, secrets.title, {});
    expect(found.map((f) => [f.number, f.status])).toEqual([
      [2, "duplicate"],
    ]);
  });

  it("refuses a duplicate, and someone neither its owner nor a builder, as if it were missing", async () => {
    const { services } = await setup();
    const first = await services.create(OLIVE, secrets);
    await services.submit(OLIVE, first.stored.request.id);
    await services.create(OLIVE, secrets);
    await services.closeAsDuplicate(OLIVE, "#2", "#1");
    const who = { name: "Payments", sourceRef: "harvester:x" };
    await expect.rejects(
      services.addRequester(BEA, "#2", who),
      expect.objectContaining({ code: "invalid_state" }),
    );
    await expect.rejects(
      services.addRequester(CAL, "#1", who),
      expect.objectContaining({ code: "not_found" }),
    );
  });

  it("takes a retry calmly after the request was closed as a repeat (#151)", async () => {
    const { services } = await setup();
    const first = await services.create(OLIVE, secrets);
    await services.submit(OLIVE, first.stored.request.id);
    await services.create(OLIVE, secrets);
    const who = { name: "Payments", sourceRef: "harvester:x" };
    await services.addRequester(BEA, "#2", who);
    await services.closeAsDuplicate(OLIVE, "#2", "#1");
    const again = await services.addRequester(BEA, "#2", who);
    expect(again.changed).toBe(false);
    await expect.rejects(
      services.addRequester(BEA, "#2", { name: "Data", sourceRef: "h:2" }),
      expect.objectContaining({ code: "invalid_state" }),
    );
  });

  it("keeps at most 200 requesters on a request (#151)", async () => {
    const { services } = await setup();
    await services.create(OLIVE, secrets);
    for (let i = 0; i < 200; i++) {
      await services.addRequester(BEA, "#1", {
        name: `T${i}`,
        sourceRef: `h:${i}`,
      });
    }
    await expect.rejects(
      services.addRequester(BEA, "#1", { name: "One more", sourceRef: "h:x" }),
      expect.objectContaining({
        code: "invalid_input",
        message: expect.stringContaining("200"),
      }),
    );
    // A retry of one already there still changes nothing.
    expect(
      (await services.addRequester(BEA, "#1", { name: "T0", sourceRef: "h:0" }))
        .changed,
    ).toBe(false);
  });

  it("removes a requester by sourceRef, for its owner or a builder, on any request (#151)", async () => {
    const { services } = await setup();
    const first = await services.create(OLIVE, secrets);
    await services.submit(OLIVE, first.stored.request.id);
    await services.create(OLIVE, secrets);
    await services.addRequester(BEA, "#2", {
      name: "Payments",
      sourceRef: "h:1",
    });
    await services.addRequester(BEA, "#2", { name: "Data", sourceRef: "h:2" });
    await services.closeAsDuplicate(OLIVE, "#2", "#1");
    expect((await services.similar(BEA, secrets.title, {})).matches[0].askedBy)
      .toBe(4);
    const gone = await services.removeRequester(BEA, "#2", " h:1 ");
    expect([gone.changed, gone.stored.request.requesters!.map((q) => q.name)])
      .toEqual([true, ["Data"]]);
    expect((await services.similar(BEA, secrets.title, {})).matches[0].askedBy)
      .toBe(3);
    // Gone already, or never there: nothing changes.
    expect((await services.removeRequester(OLIVE, "#2", "h:1")).changed).toBe(
      false,
    );
    expect((await services.removeRequester(OLIVE, "#2", "h:2")).changed).toBe(
      true,
    );
    await services.addRequester(OLIVE, "#1", { name: "Ops", sourceRef: "h:3" });
    await services.invite(OLIVE, "#1", { email: CAL, role: "observer" });
    await expect.rejects(
      services.removeRequester(CAL, "#1", "h:3"),
      expect.objectContaining({ code: "not_allowed" }),
    );
  });
});

describe("numbers", () => {
  it("numbers requests 1, 2, 3 in the order they are made", async () => {
    const { services } = await setup();
    const made = [];
    for (const title of ["One", "Two", "Three"]) {
      made.push((await services.create(OLIVE, { ...draft, title })).stored);
    }
    expect(made.map((s) => s.number)).toEqual([1, 2, 3]);
    // A retry is the same request, so it keeps its number.
    const first = await services.create(OLIVE, draft, "turn-1");
    const again = await services.create(OLIVE, draft, "turn-1");
    expect([first.stored.number, again.stored.number]).toEqual([4, 4]);
  });

  it("finds a request by its number, with or without #", async () => {
    const { services } = await setup();
    await services.create(OLIVE, draft);
    const { stored } = await services.create(OLIVE, {
      ...draft,
      title: "Rota",
    });
    expect((await services.get(OLIVE, "2")).request.id).toBe(stored.request.id);
    expect((await services.get(OLIVE, "#2")).request.id).toBe(
      stored.request.id,
    );
    const submitted = await services.submit(OLIVE, "#2");
    expect(submitted.request).toMatchObject({
      id: stored.request.id,
      status: "discussing",
    });
    await expect.rejects(
      services.get(OLIVE, "#3"),
      expect.objectContaining({ code: "not_found" }),
    );
    // Someone not on it can't learn which number it has.
    await expect.rejects(
      services.get(CAL, "#2"),
      expect.objectContaining({ code: "not_found" }),
    );
  });

  it("links an outcome spec asked for by number to the request's page by id", async () => {
    const { services } = await setup();
    const { stored } = await services.create(OLIVE, draft);
    const id = stored.request.id;
    await services.submit(OLIVE, "#1");
    await services.join(BEA, "#1");
    await services.editSpecification(BEA, "#1", {
      content: goodSpec,
      basedOnMessageIds: [],
    }, null);
    await services.propose(BEA, "#1");
    await services.agree(OLIVE, "#1", 1);
    const { document } = await services.export(
      BEA,
      "#1",
      "outcome-spec/v1+json",
    );
    expect(document).toMatchObject({
      request: { id, url: `http://127.0.0.1:3002/requests/${id}` },
    });
  });

  it("numbers requests saved before numbers, oldest first, when the next one is made", async () => {
    const { store, services } = await setup();
    const { stored } = await services.create(OLIVE, draft);
    for (const [id, at] of [["r-new", "2026-10-21"], ["r-old", "2026-10-20"]]) {
      store.requests.set(id, {
        ...stored,
        request: { ...stored.request, id, createdAt: `${at}T09:00:00.000Z` },
        number: null,
      });
    }
    const next = await services.create(OLIVE, { ...draft, title: "Rota" });
    expect(next.stored.number).toBe(4);
    expect(store.requests.get("r-old")!.number).toBe(2);
    expect(store.requests.get("r-new")!.number).toBe(3);
    // Numbering isn't a change to the request.
    expect(store.requests.get("r-old")!.version).toBe(1);
  });
});

describe("import", () => {
  const snapshot: Snapshot = {
    format: "capture-snapshot/v1",
    exportedAt: "2026-10-27T09:00:00.000Z",
    people: [
      {
        userId: "u-old",
        name: "Old Owner",
        email: "old@example.com",
        isBuilder: false,
      },
      // Already here under another id: kept as it is.
      { userId: "u-dup", name: "Bea B", email: BEA, isBuilder: true },
    ],
    requests: [],
  };

  it("brings in people and requests once, however often it runs", async () => {
    const { services } = await setup();
    const { stored } = await services.create(OLIVE, draft);
    const withRequest: Snapshot = {
      ...snapshot,
      requests: [{
        request: { ...stored.request, id: "r-old" },
        version: 4,
        idempotencyKeys: [{ userId: "id-1", key: "k" }],
        before: { name: "Old name", state: "triaged", transitions: [] },
        legacy: { source: "puddleworks" },
      }],
    };
    const first = await services.importSnapshot(withRequest);
    expect(first).toEqual({
      peopleAdded: 1,
      peopleSkipped: 1,
      loginsDropped: 0,
      loginsCarried: 0,
      requestsAdded: 1,
      requestsSkipped: 0,
      requestsNumbered: 1,
    });
    const again = await services.importSnapshot(withRequest);
    expect(again).toEqual({
      peopleAdded: 0,
      peopleSkipped: 2,
      loginsDropped: 0,
      loginsCarried: 0,
      requestsAdded: 0,
      requestsSkipped: 1,
      requestsNumbered: 0,
    });
    const imported = await services.get(OLIVE, "r-old");
    expect(imported).toMatchObject({
      version: 4,
      before: { name: "Old name" },
      number: 2,
    });
  });

  it("refuses a file whose requesters aren't a list, before writing anything (#151)", async () => {
    const { services } = await setup();
    const { stored } = await services.create(OLIVE, draft);
    const { store: there, services: other } = await setup();
    await expect.rejects(
      other.importSnapshot({
        ...snapshot,
        requests: [{
          request: {
            ...stored.request,
            id: "r-bad",
            requesters: "Payments" as unknown as [],
          },
          version: 1,
          idempotencyKeys: [],
          before: null,
          legacy: null,
        }],
      }),
      expect.objectContaining({ code: "invalid_input" }),
    );
    expect(await there.getRequest("r-bad")).toBe(undefined);
  });

  it("carries whom an agent acts for across (#155)", async () => {
    const { services } = await setup();
    await services.addPerson({
      email: "qa@example.com",
      name: "QA",
      builder: false,
      actsFor: OLIVE,
    });
    const exported = await services.exportSnapshot();
    const { store: there, services: other } = await setup();
    await other.importSnapshot(exported);
    expect(
      (await there.allPeople()).find((p) => p.email === "qa@example.com")
        ?.actsFor,
    ).toBe(OLIVE);
  });

  it("carries swamp logins across, each still one person's", async () => {
    const { services } = await setup();
    await services.updatePerson({ email: OLIVE, principal: "user:alice" });
    const exported = await services.exportSnapshot();
    expect(exported.people.find((p) => p.email === OLIVE)?.principal).toBe(
      "user:alice",
    );
    const { store: there, services: other } = await setup();
    await other.updatePerson({ email: BEA, principal: "user:bob" });
    const counts = await other.importSnapshot({
      ...snapshot,
      people: [
        { ...snapshot.people[0], principal: "user:carol" },
        // user:bob is Bea's here, so Dee comes in without it.
        {
          userId: "u-dee",
          name: "Dee",
          email: "dee@example.com",
          isBuilder: false,
          principal: "user:bob",
        },
      ],
    });
    expect(counts.loginsDropped).toBe(1);
    expect(counts.loginsCarried).toBe(1);
    expect((await other.signedIn("user:carol")).email).toBe("old@example.com");
    expect((await other.signedIn("user:bob")).email).toBe(BEA);
    expect(
      (await there.allPeople()).find((p) => p.email === "dee@example.com")
        ?.principal,
    ).toBe(undefined);
    // A login that isn't one refuses the whole file.
    await expect.rejects(
      other.importSnapshot({
        ...snapshot,
        people: [{ ...snapshot.people[0], principal: "alice" }],
      }),
      expect.objectContaining({ code: "invalid_input" }),
    );
  });

  it("numbers what it brings in, oldest first, after the requests already here", async () => {
    const { store, services } = await setup();
    const { stored } = await services.create(OLIVE, draft);
    const old = (id: string, at: string) => ({
      request: { ...stored.request, id, createdAt: `${at}T09:00:00.000Z` },
      version: 1,
      idempotencyKeys: [],
      before: null,
      legacy: null,
    });
    const saves = store.saves;
    await services.importSnapshot({
      ...snapshot,
      requests: [old("r-b", "2026-10-02"), old("r-a", "2026-10-01")],
    });
    // Each saved once, already numbered, so swamp's latest is the only one.
    expect(store.saves - saves).toBe(2);
    expect((await services.get(OLIVE, "r-a")).number).toBe(2);
    expect((await services.get(OLIVE, "r-b")).number).toBe(3);
  });

  it("keeps a snapshot's numbers, and gives the next free one where a number is taken", async () => {
    const { store, services } = await setup();
    const { stored } = await services.create(OLIVE, draft);
    const numbered = (id: string, number: number, at: string) => ({
      request: { ...stored.request, id, createdAt: `${at}T09:00:00.000Z` },
      version: 1,
      idempotencyKeys: [],
      before: null,
      legacy: null,
      number,
    });
    const counts = await services.importSnapshot({
      ...snapshot,
      requests: [
        numbered("r-one", 1, "2026-10-01"),
        numbered("r-five", 5, "2026-10-02"),
        numbered("r-five-too", 5, "2026-10-03"),
      ],
    });
    expect(counts.requestsNumbered).toBe(2);
    expect(store.requests.get("r-five")!.number).toBe(5);
    expect(store.requests.get("r-one")!.number).toBe(6);
    expect(store.requests.get("r-five-too")!.number).toBe(7);
  });

  it("refuses a file that isn't a Capture snapshot", async () => {
    const { services } = await setup();
    await expect.rejects(
      services.importSnapshot(
        { format: "something-else" } as unknown as Snapshot,
      ),
      expect.objectContaining({ code: "invalid_input" }),
    );
  });
});

describe("export", () => {
  it("brings a request saved as exported in as agreed", async () => {
    const from = await setup();
    const { stored } = await from.services.create(OLIVE, draft);
    const snapshot = JSON.parse(
      JSON.stringify(await from.services.exportSnapshot()),
    ) as Snapshot;
    const old = snapshot.requests[0].request as unknown as Record<
      string,
      unknown
    >;
    old.status = "exported";
    const to = empty();
    await to.services.importSnapshot(snapshot);
    expect(to.store.requests.get(stored.request.id)?.request.status).toBe(
      "agreed",
    );
  });

  function empty() {
    const store = new MemoryStore();
    let n = 0;
    const services = createServices({
      store,
      clock: () => "2026-10-28T09:00:00.000Z",
      newId: () => `new-${++n}`,
      appUrl: "http://127.0.0.1:3002",
    });
    return { store, services };
  }
  const byKey = <T>(map: Map<string, T>) => Object.fromEntries(map);

  it("holds everything, so an import into an empty store gives the same record", async () => {
    const from = await setup();
    const { stored } = await from.services.create(OLIVE, draft, "turn-1");
    await from.services.submit(OLIVE, stored.request.id);
    await from.services.create(BEA, { ...draft, title: "Rota" });
    const snapshot = await from.services.exportSnapshot();
    expect(snapshot).toMatchObject({
      format: "capture-snapshot/v1",
      exportedAt: "2026-10-22T09:00:00.000Z",
    });
    // It goes through a file, so only what survives JSON counts.
    const file = JSON.parse(JSON.stringify(snapshot)) as Snapshot;
    const to = empty();
    expect(await to.services.importSnapshot(file)).toEqual({
      peopleAdded: 3,
      peopleSkipped: 0,
      loginsDropped: 0,
      loginsCarried: 0,
      requestsAdded: 2,
      requestsSkipped: 0,
      requestsNumbered: 0,
    });
    expect(byKey(to.store.people)).toEqual(byKey(from.store.people));
    expect(byKey(to.store.requests)).toEqual(byKey(from.store.requests));
    expect(await to.services.importSnapshot(file)).toMatchObject({
      peopleAdded: 0,
      requestsAdded: 0,
    });
  });

  it("gives back the same request for a key logged before the move", async () => {
    const from = await setup();
    const { stored } = await from.services.create(OLIVE, draft, "turn-1");
    const to = empty();
    await to.services.importSnapshot(await from.services.exportSnapshot());
    const again = await to.services.create(OLIVE, draft, "turn-1");
    expect(again.created).toBe(false);
    expect(again.stored.request.id).toBe(stored.request.id);
    expect(again.stored.number).toBe(1);
  });
});

describe("the spec hash agreeing records", () => {
  it("covers risk, size and what higher risk needs, so a result built from a spec without them is refused", async () => {
    const { services } = await setup();
    const { stored } = await services.create(OLIVE, draft);
    const id = stored.request.id;
    await services.submit(OLIVE, id);
    await services.join(BEA, id);
    const content = {
      ...goodSpec,
      effects: { kind: "read" as const, changes: [] },
      risk: "high" as const,
      complexity: "large" as const,
      security: ["Reads stock levels only"],
      approvers: ["Ian from IT"],
      environment: "The desk Mac",
      operationalExpectations: ["Olive is told when a run fails"],
    };
    await services.editSpecification(BEA, id, {
      content,
      basedOnMessageIds: [],
    }, null);
    await services.propose(BEA, id);
    const { stored: done, document } = await services.agree(OLIVE, id, 1);
    const { specHash } = done.request.agreements[0];
    expect(specHash).toBe(await sha256(specHashInput(content)));
    expect(document.specification).toMatchObject({
      risk: "high",
      security: ["Reads stock levels only"],
    });
    // A factory that dropped a field it didn't know works out another hash.
    const { security: _, ...withoutSecurity } = content;
    const other = await sha256(specHashInput(withoutSecurity));
    expect(other === specHash).toBe(false);
    const source = {
      url: `http://127.0.0.1:3002/requests/${id}`,
      version: 1,
    };
    await expect.rejects(
      services.recordBuildResult(
        BEA,
        releasingResult({ source: { ...source, specHash: other } }),
      ),
      expect.objectContaining({ code: "invalid_state" }),
    );
    const built = await services.recordBuildResult(
      BEA,
      releasingResult({ source: { ...source, specHash } }),
    );
    expect(built.request.status).toBe("building");
  });
});

describe("build results", () => {
  async function agreed() {
    const { store, services } = await setup();
    const { stored } = await services.create(OLIVE, draft);
    const id = stored.request.id;
    await services.submit(OLIVE, id);
    await services.join(BEA, id);
    await services.editSpecification(BEA, id, {
      content: goodSpec,
      basedOnMessageIds: [],
    }, null);
    await services.propose(BEA, id);
    const { stored: done } = await services.agree(OLIVE, id, 1);
    const result = releasingResult({
      source: {
        url: `http://127.0.0.1:3002/requests/${id}`,
        version: 1,
        specHash: done.request.agreements[0].specHash,
      },
    });
    return { store, services, id, result };
  }

  const test = {
    version: "2026.10.23.1",
    results: [{
      phrase: "what should I order this week",
      outcome: "answered" as const,
    }],
  };

  it("records a result against the request its source names, then the owner's router test releases it", async () => {
    const { services, id, result } = await agreed();
    const stored = await services.recordBuildResult(BEA, result);
    expect(stored.request.id).toBe(id);
    expect(stored.request.status).toBe("building");
    expect(stored.request.buildResults[0].result).toEqual(result);
    await expect.rejects(
      services.recordRouterTest(BEA, id, test),
      expect.objectContaining({ code: "not_allowed" }),
    );
    const tested = await services.recordRouterTest(OLIVE, id, test);
    expect(tested.request.status).toBe("released");
  });

  it("saves nothing when the same result is recorded again", async () => {
    const { store, services, result } = await agreed();
    await services.recordBuildResult(BEA, result);
    const saves = store.saves;
    const again = await services.recordBuildResult(BEA, result);
    expect(store.saves).toBe(saves);
    expect(again.request.buildResults).toHaveLength(1);
  });

  it("refuses a result that isn't a build-result/v1 or /v2, saying what is wrong", async () => {
    const { services } = await agreed();
    await expect.rejects(
      services.recordBuildResult(BEA, { apiVersion: "x" }),
      expect.objectContaining({
        code: "invalid_input",
        message: expect.stringContaining(
          'That isn\'t a build-result/v1 or /v2: apiVersion must be "puddleworks.dev/build-result/v1" or "puddleworks.dev/build-result/v2".',
        ),
      }),
    );
  });

  it("refuses a result with no source, or one for another Capture", async () => {
    const { services, result } = await agreed();
    const { source: _, ...noSource } = result;
    await expect.rejects(
      services.recordBuildResult(BEA, noSource),
      expect.objectContaining({
        code: "invalid_input",
        message:
          "The build result has no source, so Capture can't tell which request it was built for.",
      }),
    );
    await expect.rejects(
      services.recordBuildResult(BEA, {
        ...result,
        source: { ...result.source, url: "https://elsewhere.example/r/1" },
      }),
      expect.objectContaining({
        code: "invalid_input",
        message:
          "The build result is for https://elsewhere.example/r/1, which isn't a request page: requests here are at http://127.0.0.1:3002/requests/<id>.",
      }),
    );
  });

  it("finds the request from its page's last segment, whatever appUrl was or how the host is written", async () => {
    const { store, services, id, result } = await agreed();
    // The outcome spec was agreed at 127.0.0.1:3002; appUrl has moved since.
    const moved = (appUrl: string) =>
      createServices({
        store,
        clock: () => "2026-10-23T09:00:00.000Z",
        newId: () => "new",
        appUrl,
      });
    const served = moved("https://Capture.example.com:443");
    expect((await served.recordBuildResult(BEA, result)).request.buildResults)
      .toHaveLength(1);
    // As a factory's new URL().href writes it: host lower-cased, no :443.
    const rewritten = releasingResult({
      ...result,
      builtAt: "2026-10-23T10:00:00.000Z",
      source: {
        ...result.source,
        url: `https://capture.example.com/requests/${id}`,
      },
      // A label of its own: one already used can't name another result (#145).
      published: { version: "2026.10.23.2", visibility: "public" },
    });
    expect(
      (await served.recordBuildResult(BEA, rewritten)).request.buildResults,
    ).toHaveLength(2);
    await expect.rejects(
      services.recordBuildResult(BEA, {
        ...result,
        source: {
          ...result.source,
          url: "https://capture.example.com/requests/no-such-id",
        },
      }),
      expect.objectContaining({
        code: "not_found",
        message: (await services.recordBuildResult(CAL, result).catch((e) =>
          e
        )).message,
      }),
    );
  });

  it("answers a request someone can't see as missing", async () => {
    const { services, result } = await agreed();
    await expect.rejects(
      services.recordBuildResult(CAL, result),
      expect.objectContaining({ code: "not_found" }),
    );
  });

  it("keeps the build results through a snapshot", async () => {
    const { services, id, result } = await agreed();
    await services.recordBuildResult(BEA, result);
    await services.recordRouterTest(OLIVE, id, test);
    const file = JSON.parse(
      JSON.stringify(await services.exportSnapshot()),
    ) as Snapshot;
    const store = new MemoryStore();
    const to = createServices({
      store,
      clock: () => "2026-10-28T09:00:00.000Z",
      newId: () => "new",
      appUrl: "http://127.0.0.1:3002",
    });
    await to.importSnapshot(file);
    expect(store.requests.get(id)?.request).toMatchObject({
      status: "released",
      buildResults: [{ result }],
      routerTests: [{ version: "2026.10.23.1" }],
    });
  });
});

describe("Quick Agree through the services", () => {
  it("lets only someone in the people list be named, and not by a stand-in or themselves", async () => {
    const { services } = await setup();
    await expect.rejects(
      services.addPerson({
        email: "qa@example.com",
        name: "QA",
        builder: false,
        actsFor: "nobody@example.com",
      }),
      expect.objectContaining({ code: "invalid_input" }),
    );
    await expect.rejects(
      services.updatePerson({ email: OLIVE, actsFor: OLIVE }),
      expect.objectContaining({ code: "invalid_input" }),
    );
    const qa = await services.addPerson({
      email: "qa@example.com",
      name: "QA",
      builder: false,
      actsFor: "Olive@Example.com",
    });
    expect(qa.actsFor).toBe(OLIVE);
    expect(
      (await services.updatePerson({ email: "qa@example.com", actsFor: "" }))
        .actsFor,
    ).toBe(undefined);
  });

  it("submits and withdraws for the owner, reopens, and refuses an agent acting for someone else", async () => {
    const { services } = await setup();
    await services.addPerson({
      email: "qa@example.com",
      name: "QA",
      builder: false,
      actsFor: OLIVE,
    });
    await services.create(OLIVE, draft);
    const { stored } = await services.onBehalf(
      "qa@example.com",
      "#1",
      "submit",
      "strong",
    );
    expect(stored.request.status).toBe("discussing");
    const gone = await services.onBehalf(
      "qa@example.com",
      "#1",
      "withdraw",
      "repeat of #3",
    );
    expect(gone.stored.request.status).toBe("withdrawn");
    expect((await services.reopen(OLIVE, "#1")).request.status).toBe(
      "discussing",
    );
    await services.create(CAL, draft);
    await expect.rejects(
      services.onBehalf("qa@example.com", "#2", "submit", "x"),
      expect.objectContaining({ code: "not_found" }),
    );
  });

  it("triage plans without changing anything, then applies as Quick Agree's steps", async () => {
    const { services } = await setup();
    await services.addPerson({
      email: "qa@example.com",
      name: "QA",
      builder: false,
      actsFor: OLIVE,
    });
    await services.create(OLIVE, {
      ...draft,
      title: "Scan git history for secrets",
    });
    await services.create(OLIVE, {
      ...draft,
      title: "Scan the git history for secrets",
    });
    await services.create(OLIVE, { ...draft, title: "Recipe wanted: pwd" });
    const planned = await services.triage("qa@example.com", {}, false);
    expect(planned.plan.actions.map((a) => [a.number, a.step])).toEqual([
      [2, "close_as_duplicate"],
      [3, "withdraw"],
    ]);
    expect((await services.get(OLIVE, "#2")).request.status).toBe("draft");
    const applied = await services.triage("qa@example.com", {}, true);
    expect(applied.refused).toEqual([]);
    const two = (await services.get(OLIVE, "#2")).request;
    expect([two.status, two.transitions.at(-1)!.note]).toEqual([
      "duplicate",
      "Quick Agree: repeats draft #1",
    ]);
    expect((await services.reopen(OLIVE, "#2")).request.status).toBe("draft");
    await expect.rejects(
      services.triage(OLIVE, {}, false),
      expect.objectContaining({ code: "not_allowed" }),
    );
  });

  it("triage never closes the owner's draft into a request the owner can't read (#158)", async () => {
    const { services } = await setup();
    await services.addPerson({
      email: "qa@example.com",
      name: "QA",
      builder: false,
      actsFor: OLIVE,
    });
    const cals = await services.create(CAL, {
      ...draft,
      title: "Scan git history for leaked secrets",
    });
    await services.submit(CAL, cals.stored.request.id);
    await services.create(OLIVE, {
      ...draft,
      title: "Scan git history for secrets",
    });
    const { plan } = await services.triage("qa@example.com", {}, false);
    expect(plan.actions).toEqual([]);
    expect(plan.shortlist.map((s) => s.number)).toEqual([2]);
  });

  it("triage records a step it can't take, a request gone or changed since the plan, and takes the rest (#158)", async () => {
    const store = new MemoryStore();
    let n = 0;
    const services = createServices({
      store,
      clock: () => "2026-10-22T09:00:00.000Z",
      newId: () => `id-${++n}`,
      appUrl: "http://127.0.0.1:3002",
    });
    await services.addPerson({ email: OLIVE, name: "Olive", builder: false });
    await services.addPerson({
      email: "qa@example.com",
      name: "QA",
      builder: false,
      actsFor: OLIVE,
    });
    await services.create(OLIVE, { ...draft, title: "Recipe wanted: pwd" });
    const gone = (await services.create(OLIVE, {
      ...draft,
      title: "Recipe wanted: ls",
    })).stored.request.id;
    const changed = (await services.create(OLIVE, {
      ...draft,
      title: "Recipe wanted: cd",
    })).stored.request.id;
    // #4 is the repeat target of #5, and is gone by the time #5 is closed.
    const target = (await services.create(OLIVE, {
      ...draft,
      title: "Scan git history for secrets",
    })).stored.request.id;
    await services.create(OLIVE, {
      ...draft,
      title: "Scan the git history for secrets",
    });
    const get = store.getRequest.bind(store);
    let planned = false;
    // After the plan, two requests are gone and another was withdrawn by hand.
    store.getRequest = async (id: string) => {
      if (planned && (id === gone || id === target)) return undefined;
      const s = await get(id);
      return planned && id === changed && s
        ? { ...s, request: { ...s.request, status: "withdrawn" as const } }
        : s;
    };
    const all = store.allRequests.bind(store);
    store.allRequests = async () => {
      const out = await all();
      planned = true;
      return out;
    };
    const { plan, refused } = await services.triage(
      "qa@example.com",
      {},
      true,
    );
    expect(plan.actions.map((a) => [a.number, a.step])).toEqual([
      [1, "withdraw"],
      [2, "withdraw"],
      [3, "withdraw"],
      [5, "close_as_duplicate"],
    ]);
    expect(refused.map((r) => r.id)).toEqual([
      gone,
      changed,
      plan.actions[3].id,
    ]);
    expect(refused[0].reason).toBe("#2 is gone since the plan was made.");
    // The repeat's target went, so the repeat is refused, not crashed on.
    expect(refused[2].reason).toBe("#4 is gone since the plan was made.");
    planned = false;
    expect((await services.get(OLIVE, "#1")).request.status).toBe(
      "withdrawn",
    );
  });

  /** Services with Quick Agree's limits, a clock to move, and QA acting for Olive. */
  async function agreeing(limits?: QuickAgreeLimits) {
    const store = new MemoryStore();
    let n = 0;
    const clock = { now: "2026-10-22T09:00:00.000Z" };
    const services = createServices({
      store,
      clock: () => clock.now,
      newId: () => `id-${++n}`,
      appUrl: "http://127.0.0.1:3002",
      quickAgree: limits,
    });
    await services.addPerson({ email: OLIVE, name: "Olive", builder: false });
    await services.addPerson({ email: BEA, name: "Bea", builder: true });
    await services.addPerson({ email: CAL, name: "Cal", builder: false });
    await services.addPerson({
      email: "qa@example.com",
      name: "QA",
      builder: false,
      actsFor: OLIVE,
    });
    /** A low-risk request up for agreement, submitted by QA, that Cal reviewed. */
    const ready = async (review = true) => {
      const { stored } = await services.create(OLIVE, draft);
      const id = stored.request.id;
      await services.onBehalf("qa@example.com", id, "submit", "strong");
      await services.join(BEA, id);
      await services.editSpecification(BEA, id, {
        content: {
          ...goodSpec,
          risk: "low",
          complexity: "small",
          effects: { kind: "read" as const, changes: [] },
        },
        basedOnMessageIds: [],
      }, null);
      await services.propose(BEA, id);
      if (review) {
        await services.invite(OLIVE, id, { email: CAL, role: "reviewer" });
        await services.recordReview(CAL, id, {
          verdict: "ready",
          summary: "",
          findings: [],
        }, 1);
      }
      return id;
    };
    return { services, clock, ready };
  }

  it("refuses to agree while Quick Agree is off, even a reviewed request (#155)", async () => {
    const { services, ready } = await agreeing();
    const id = await ready();
    await expect.rejects(
      services.onBehalf("qa@example.com", id, "agree", "x"),
      expect.objectContaining({
        code: "not_allowed",
        message: expect.stringContaining("Quick Agree is off"),
      }),
    );
  });

  it("counts its own agreements of the last 7 days, and the agreed requests waiting (#155)", async () => {
    const { services, clock, ready } = await agreeing({
      maxRisk: "low",
      perWeek: 1,
      pauseAt: 3,
    });
    const first = await ready();
    expect(
      (await services.onBehalf("qa@example.com", first, "agree", "x")).stored
        .request.status,
    ).toBe("agreed");
    // Eight days on, that agreement no longer counts, nor does the owner's own.
    clock.now = "2026-10-30T09:00:00.000Z";
    await services.agree(OLIVE, await ready(), 1);
    const third = await ready();
    expect(
      (await services.onBehalf("qa@example.com", third, "agree", "x")).stored
        .request.status,
    ).toBe("agreed");
    const fourth = await ready();
    const stopped = await services.onBehalf(
      "qa@example.com",
      fourth,
      "agree",
      "x",
    ).catch((e) => e);
    expect(stopped.message).toMatch(
      /agreed 1 in the last 7 days.*paused: 3 agreed/,
    );
  });

  it("refuses a verdict the agent recorded itself as the reviewer (#155)", async () => {
    const { services, ready } = await agreeing({
      maxRisk: "low",
      perWeek: 5,
      pauseAt: 5,
    });
    const id = await ready(false);
    await services.invite(OLIVE, id, {
      email: "qa@example.com",
      role: "reviewer",
    });
    await services.recordReview("qa@example.com", id, {
      verdict: "ready",
      summary: "",
      findings: [],
    }, 1);
    await expect.rejects(
      services.onBehalf("qa@example.com", id, "agree", "x"),
      expect.objectContaining({
        message: expect.stringContaining("No reviewer has passed"),
      }),
    );
  });

  it("answers a request it doesn't act for as missing, and reopens its own withdrawal (#155)", async () => {
    const { services } = await agreeing();
    const mine = (await services.create(OLIVE, draft)).stored.request.id;
    await services.create(CAL, draft);
    const missing = await services.onBehalf(
      "qa@example.com",
      "#9",
      "submit",
      "x",
    )
      .catch((e) => e);
    const cals = await services.onBehalf("qa@example.com", "#2", "submit", "x")
      .catch((e) => e);
    expect(cals.code).toBe("not_found");
    expect([cals.code, cals.message])
      .toEqual([missing.code, missing.message.replace("#9", "#2")]);
    await services.onBehalf("qa@example.com", mine, "withdraw", "repeat");
    expect((await services.reopen("qa@example.com", mine)).request.status)
      .toBe("draft");
    // Once it no longer acts for the owner, it can't reopen what it withdrew (F5).
    await services.onBehalf("qa@example.com", mine, "withdraw", "repeat");
    await services.updatePerson({ email: "qa@example.com", actsFor: "" });
    await expect.rejects(
      services.reopen("qa@example.com", mine),
      expect.objectContaining({ code: "not_allowed" }),
    );
    expect((await services.reopen(OLIVE, mine)).request.status).toBe("draft");
    await services.updatePerson({ email: "qa@example.com", actsFor: OLIVE });
    // Someone else who can't read it still finds nothing.
    await services.onBehalf("qa@example.com", mine, "withdraw", "repeat");
    await expect.rejects(
      services.reopen(CAL, mine),
      expect.objectContaining({ code: "not_found" }),
    );
  });
});

describe("counting requests by stage (#925)", () => {
  // Copies of one request the person is on, each in `status`: a fixture
  // shortcut, as only the status is counted.
  async function fill(
    store: MemoryStore,
    template: string,
    status: "duplicate" | "agreed",
    n: number,
  ) {
    const base = store.requests.get(template)!;
    for (let i = 0; i < n; i++) {
      const copy = structuredClone(base);
      copy.request.id = `${template}-${status}-${i}`;
      copy.request.status = status;
      copy.number = 1000 + store.requests.size;
      store.requests.set(copy.request.id, copy);
    }
    await Promise.resolve();
  }

  it("counts 1,200 requests in one stage exactly, past list_requests' limit (R3)", async () => {
    const { store, services } = await setup();
    const { stored } = await services.create(OLIVE, draft);
    await fill(store, stored.request.id, "duplicate", 1200);
    const one = await services.count(OLIVE, "duplicate");
    expect(one.total).toBe(1200);
    expect(one.nonEmpty).toEqual([
      { stage: "duplicate", name: "Duplicate", requests: 1200 },
    ]);
    const listed = await services.list(OLIVE, {
      scope: "mine",
      status: "duplicate",
      max: 500,
    });
    expect(listed.items).toHaveLength(500);
    expect(listed.truncated).toBe(true);
    const all = await services.count(OLIVE);
    expect(all.total).toBe(1201);
    expect(
      all.stages.filter((s) => s.requests > 0).map((
        s,
      ) => [s.stage, s.requests]),
    ).toEqual([["draft", 1], ["duplicate", 1200]]);
  });

  it("gives 0 for a stage with none, and 0 for it among every stage (R4)", async () => {
    const { services } = await setup();
    await services.create(OLIVE, draft);
    const none = await services.count(OLIVE, "declined");
    expect(none.total).toBe(0);
    expect(none.nonEmpty).toEqual([]);
    const all = await services.count(OLIVE);
    expect(all.stages).toHaveLength(9);
    expect(all.stages.find((s) => s.stage === "declined")?.requests).toBe(0);
  });

  it("counts only the requests the person acting is on (R5)", async () => {
    const { store, services } = await setup();
    const { stored: mine } = await services.create(OLIVE, draft);
    const { stored: theirs } = await services.create(CAL, {
      ...draft,
      title: "Cal's own",
    });
    await fill(store, theirs.request.id, "agreed", 3);
    await services.submit(OLIVE, mine.request.id);
    await services.join(BEA, mine.request.id);
    expect((await services.count(OLIVE)).total).toBe(1);
    expect((await services.count(OLIVE, "agreed")).total).toBe(0);
    expect((await services.count(CAL, "agreed")).total).toBe(3);
    // A builder counts what they joined, and not what they could join.
    expect((await services.count(BEA)).total).toBe(1);
    await expect.rejects(
      services.count("nobody@example.com"),
      expect.objectContaining({ code: "not_found" }),
    );
  });

  it("changes no request and saves nothing (R6)", async () => {
    const { store, services } = await setup();
    const { stored } = await services.create(OLIVE, draft);
    await services.submit(OLIVE, stored.request.id);
    await fill(store, stored.request.id, "agreed", 5);
    const before = structuredClone([...store.requests.entries()]);
    const saves = store.saves;
    await services.count(OLIVE);
    await services.count(OLIVE, "agreed");
    expect(store.saves).toBe(saves);
    expect([...store.requests.entries()]).toEqual(before);
  });
});
