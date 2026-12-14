// Asking Search about every new request: the swamp run it makes, reading its
// search-result/v1, carrying on when it fails, and what the request keeps.
import type { RegistrySearch } from "../domain/index.ts";
import { describe, expect, it } from "../domain/test_bdd.ts";
import { MemoryStore } from "./memory_store.ts";
import { askSearch, type Exec, parseSearchResult } from "./search_client.ts";
import { createServices } from "./services.ts";

const AT = "2026-12-01T09:00:00.000Z";
const FORMAT = "puddleworks.dev/search-result/v1";
const REPO = "/work/capture-repo";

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
  const cwds: string[] = [];
  const exec: Exec = (args, cwd) => {
    calls.push(args);
    cwds.push(cwd);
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
  return { exec, calls, cwds };
}

describe("asking Search", () => {
  it("runs the Search behavior's find with what was asked, as literal JSON", async () => {
    const { exec, calls } = searchWith(result([]));
    await askSearch(
      "list 'stale' branches",
      "capture:r-1",
      exec,
      "search",
      AT,
      REPO,
    );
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

  it("runs it in the repository Capture runs in, not wherever swamp was started", async () => {
    const { exec, cwds } = searchWith(result([]));
    await askSearch("stale branches", "r", exec, "search", AT, REPO);
    expect(cwds).toEqual([REPO]);
  });

  it("keeps Search's result, with each candidate's barriers", async () => {
    const barriers = [{ key: "licence", text: "No licence." }];
    const { exec } = searchWith(
      result([candidate("@acme/stale", { fromCollective: true, barriers })]),
    );
    const search = await askSearch(
      "stale branches",
      "r",
      exec,
      "search",
      AT,
      REPO,
    );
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
      () =>
        Promise.resolve({
          code: 1,
          stdout: "",
          stderr: JSON.stringify({ error: "boom", code: "method_failed" }),
        }),
      () =>
        Promise.resolve({
          code: 0,
          stdout: "",
          stderr: JSON.stringify({ code: "model_not_found" }),
        }),
    ];
    for (const exec of failures) {
      const search = await askSearch(
        "stale branches",
        "r",
        exec,
        "search",
        AT,
        REPO,
      );
      expect(search).toMatchObject({
        ok: false,
        found: [],
        hint: null,
        query: "stale branches",
        searchedAt: AT,
      });
      expect("setUp" in search).toBe(false);
    }
  });

  it("records that Search isn't set up when swamp has no behavior by that name", async () => {
    // What swamp prints, on stderr with exit code 1, for a missing behavior.
    const exec: Exec = () =>
      Promise.resolve({
        code: 1,
        stdout: "",
        stderr: JSON.stringify(
          { error: "Behavior not found: search", code: "model_not_found" },
          null,
          2,
        ) + "\n",
      });
    const search = await askSearch(
      "stale branches",
      "r",
      exec,
      "search",
      AT,
      REPO,
    );
    expect(search).toMatchObject({
      ok: false,
      setUp: false,
      found: [],
      hint: null,
      query: "stale branches",
    });
  });

  it("never passes a behavior name that isn't one as an argument", async () => {
    const { exec, calls } = searchWith(result([]));
    const search = await askSearch("x", "r", exec, "--repo-dir=/", AT, REPO);
    expect(search.ok).toBe(false);
    expect(calls).toEqual([]);
  });

  it("keeps a result at every size limit", async () => {
    const big = candidate("@a/" + "n".repeat(197), {
      description: "d".repeat(2_000),
      labels: Array(50).fill("l".repeat(100)),
      version: "v".repeat(100),
      facts: Object.fromEntries(
        Array.from({ length: 50 }, (_, i) => [`k${i}`, "f".repeat(150)]),
      ),
      barriers: Array.from({ length: 20 }, (_, i) => ({
        key: `${i}`.padEnd(100, "k"),
        text: "t".repeat(4_000),
      })),
    });
    const { exec } = searchWith(result(Array(20).fill(big)));
    const search = await askSearch(
      "stale branches",
      "r",
      exec,
      "search",
      AT,
      REPO,
    );
    expect(search.ok).toBe(true);
    expect(search.found.length).toBe(20);
  });

  it("keeps the barrier Search writes for 20 unreadable review files of 120 characters", async () => {
    const names = Array.from(
      { length: 20 },
      (_, i) => `_scope_name-${i}`.padEnd(120, "f"),
    );
    const text = "These review files are not valid rubrics: " +
      names.join(", ");
    const { exec } = searchWith(result([candidate("@a/x", {
      barriers: [{ key: "review-unreadable", text }],
    })]));
    const search = await askSearch(
      "stale branches",
      "r",
      exec,
      "search",
      AT,
      REPO,
    );
    expect(text.length > 2_400).toBe(true);
    expect(search.ok).toBe(true);
    expect(search.found[0].barriers).toEqual([
      { key: "review-unreadable", text },
    ]);
  });

  it("records ok: false rather than store an answer too big to keep", async () => {
    const oversized = [
      result([candidate("@a/" + "n".repeat(198))]),
      result([candidate("@a/x", { description: "d".repeat(2_001) })]),
      result([candidate("@a/x", { labels: Array(51).fill("l") })]),
      result([candidate("@a/x", { labels: ["l".repeat(101)] })]),
      result([candidate("@a/x", { version: "v".repeat(101) })]),
      result([candidate("@a/x", { facts: { big: "f".repeat(10_001) } })]),
      result([candidate("@a/x", {
        facts: Object.fromEntries(
          Array.from({ length: 51 }, (_, i) => [`k${i}`, 1]),
        ),
      })]),
      result([candidate("@a/x", {
        barriers: Array.from({ length: 21 }, (_, i) => ({
          key: `k${i}`,
          text: "t",
        })),
      })]),
      result([candidate("@a/x", {
        barriers: [{ key: "k".repeat(101), text: "t" }],
      })]),
      result([candidate("@a/x", {
        barriers: [{ key: "k", text: "t".repeat(4_001) }],
      })]),
      result(Array(21).fill(candidate("@a/x"))),
      result([], { query: "q".repeat(2_001) }),
      result([], { ref: "r".repeat(201) }),
      result([], {
        scope: { collectives: Array(51).fill("c"), registry: true },
      }),
      result([], {
        hint: { suggestion: "create", verdicts: [], reason: "r".repeat(2_001) },
      }),
      result([], {
        hint: {
          suggestion: "create",
          verdicts: Array(21).fill("v"),
          reason: "",
        },
      }),
    ];
    for (const attributes of oversized) {
      const { exec } = searchWith(attributes);
      const search = await askSearch(
        "stale branches",
        "r",
        exec,
        "search",
        AT,
        REPO,
      );
      expect(search).toMatchObject({ ok: false, found: [], hint: null });
    }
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
          REPO,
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

  it("lists a given candidate once when Search finds it too, whatever spaces it was given with", async () => {
    const { services } = await setup();
    const { stored } = await services.create("olive@example.com", {
      title: "Recipe wanted: stock",
      initialDescription: "",
      candidateExtensions: [" @a/given "],
    });
    expect(stored.request.specifications[0].content.recipe?.candidateExtensions)
      .toEqual(["@a/given", "@b/stock"]);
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

  it("leaves out a found name that can't be a candidate, and logs the request anyway", async () => {
    const store = new MemoryStore();
    const services = createServices({
      store,
      clock: () => AT,
      newId: () => "r-1",
      appUrl: "http://127.0.0.1:3002",
      // Not read through parseSearchResult: whatever the search gives back.
      search: () =>
        Promise.resolve({
          ...result([
            candidate(""),
            candidate("   "),
            candidate("@a/" + "n".repeat(198)),
            candidate("@b/stock"),
          ]),
          hint: null,
        } as RegistrySearch),
    });
    await services.addPerson({
      email: "olive@example.com",
      name: "Olive Owner",
      builder: false,
    });
    const { stored } = await services.create("olive@example.com", {
      title: "Stock counts",
      initialDescription: "",
    });
    expect(stored.request.specifications[0].content.recipe?.candidateExtensions)
      .toEqual(["@b/stock"]);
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
