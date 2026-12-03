// Asking Search about every new request: the swamp run it makes, reading its
// search-result/v1, carrying on when it fails, and what the request keeps.
import { describe, expect, it } from "../domain/test_bdd.ts";
import { MemoryStore } from "./memory_store.ts";
import { askSearch, type Exec, parseSearchResult } from "./search_client.ts";
import { createServices } from "./services.ts";

const AT = "2026-12-01T09:00:00.000Z";
const FORMAT = "puddleworks.dev/search-result/v1";

function candidate(name: string, over: Record<string, unknown> = {}) {
  return {
    name,
    description: `${name} does it`,
    labels: [],
    fromCollective: false,
    version: "1.0.0",
    facts: null,
    barriers: [],
    ...over,
  };
}

function result(found: unknown[], over: Record<string, unknown> = {}) {
  return {
    format: FORMAT,
    ref: null,
    query: "stale branches",
    scope: { collectives: ["acme"], registry: true },
    filters: { label: "", contentType: "", licensed: false },
    searchedAt: AT,
    ok: true,
    found,
    hint: found.length
      ? { suggestion: "smoosh", verdicts: ["recipe-in-pack"], reason: "Fits." }
      : { suggestion: "create", verdicts: ["build-functionality"], reason: "" },
    ...over,
  };
}

/** A fake swamp that answers `behavior run` as swamp does, and says what it was asked. */
function searchWith(attributes: unknown, code = 0) {
  const calls: string[][] = [];
  const exec: Exec = (args) => {
    calls.push(args);
    return Promise.resolve({
      code,
      stdout: JSON.stringify({
        status: "succeeded",
        dataArtifacts: [
          { name: "cache", attributes: { entries: {} } },
          { name: "result", attributes },
        ],
      }),
      stderr: "",
    });
  };
  return { exec, calls };
}

describe("asking Search", () => {
  it("runs the Search behavior's find with what was asked, as literal JSON", async () => {
    const { exec, calls } = searchWith(result([]));
    await askSearch("list 'stale' branches", "capture:r-1", exec, "search", AT);
    expect(calls).toEqual([[
      "behavior",
      "run",
      "search",
      "find",
      "--input",
      JSON.stringify({
        text: "list 'stale' branches",
        max: 3,
        barriers: true,
        ref: "capture:r-1",
      }),
      "--literal-inputs",
      "--json",
    ]]);
  });

  it("keeps Search's result, with each candidate's barriers", async () => {
    const barriers = [{ key: "licence", text: "No licence." }];
    const { exec } = searchWith(
      result([candidate("@acme/stale", { fromCollective: true, barriers })]),
    );
    const search = await askSearch("stale branches", "r", exec, "search", AT);
    expect(search).toMatchObject({
      format: FORMAT,
      ok: true,
      scope: { collectives: ["acme"], registry: true },
      hint: { suggestion: "smoosh" },
    });
    expect(search.found[0]).toMatchObject({
      name: "@acme/stale",
      fromCollective: true,
      barriers,
    });
  });

  it("records ok: false and carries on when Search fails, isn't installed or answers oddly", async () => {
    const failures: Exec[] = [
      searchWith(result([]), 1).exec,
      () => Promise.reject(new Error("timed out")),
      () => Promise.resolve({ code: 0, stdout: "not json", stderr: "" }),
      () =>
        Promise.resolve({
          code: 0,
          stdout: JSON.stringify({ dataArtifacts: [] }),
          stderr: "",
        }),
      searchWith(result([], { format: "puddleworks.dev/search-result/v9" }))
        .exec,
      searchWith({ ...result([]), found: undefined }).exec,
    ];
    for (const exec of failures) {
      const search = await askSearch("stale branches", "r", exec, "search", AT);
      expect(search).toMatchObject({
        ok: false,
        found: [],
        hint: null,
        query: "stale branches",
        searchedAt: AT,
      });
    }
  });

  it("never passes a behavior name that isn't one as an argument", async () => {
    const { exec, calls } = searchWith(result([]));
    const search = await askSearch("x", "r", exec, "--repo-dir=/", AT);
    expect(search.ok).toBe(false);
    expect(calls).toEqual([]);
  });

  it("ignores fields it doesn't know, and refuses a result without a format", () => {
    expect("extra" in parseSearchResult({ ...result([]), extra: 1 })).toBe(
      false,
    );
    const { format: _, ...unversioned } = result([]);
    expect(() => parseSearchResult(unversioned)).toThrowError();
  });
});

describe("logging a request asks Search", () => {
  async function setup() {
    const store = new MemoryStore();
    const asked: { text: string; ref: string }[] = [];
    const services = createServices({
      store,
      clock: () => AT,
      newId: () => "r-1",
      appUrl: "http://127.0.0.1:3002",
      search: (text, ref, at) => {
        asked.push({ text, ref });
        return askSearch(
          text,
          ref,
          searchWith(result([candidate("@b/stock"), candidate("@a/given")]))
            .exec,
          "search",
          at,
        );
      },
    });
    await services.addPerson({
      email: "olive@example.com",
      name: "Olive Owner",
      builder: false,
    });
    return { services, asked };
  }

  it("asks with the phrase and the request's id, and adds what it finds after the candidates given", async () => {
    const { services, asked } = await setup();
    const { stored } = await services.create("olive@example.com", {
      title: "Recipe wanted: stock",
      initialDescription: "",
      phrase: "what stock should I order",
      candidateExtensions: ["@a/given"],
    });
    expect(asked).toEqual([{
      text: "what stock should I order",
      ref: "capture:r-1",
    }]);
    expect(stored.request.id).toBe("r-1");
    expect(stored.request.specifications[0].content.recipe?.candidateExtensions)
      .toEqual(["@a/given", "@b/stock"]);
    expect(stored.request.registrySearch).toMatchObject({
      format: FORMAT,
      ok: true,
      hint: { suggestion: "smoosh" },
    });
  });

  it("asks about a request with no phrase, such as a capture: turn or Dredge intake, by its title", async () => {
    const { services, asked } = await setup();
    const { stored } = await services.create("olive@example.com", {
      title: "Weekly stock counts",
      initialDescription: "We copy counts from paper every Friday.",
    });
    expect(asked.map((a) => a.text)).toEqual(["Weekly stock counts"]);
    expect(stored.request.specifications[0].content.recipe?.candidateExtensions)
      .toEqual(["@b/stock", "@a/given"]);
  });

  it("doesn't ask again when a retry gives back the same request", async () => {
    const { services, asked } = await setup();
    const input = { title: "Stock counts", initialDescription: "" };
    await services.create("olive@example.com", input, "turn-1");
    const again = await services.create("olive@example.com", input, "turn-1");
    expect(again.created).toBe(false);
    expect(asked.length).toBe(1);
  });
});
