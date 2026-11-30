// The registry search every new request gets: what is searched for, with
// which filters, what is kept, and the reuse, smoosh or create hint.
import { describe, expect, it } from "../domain/test_bdd.ts";
import { MemoryStore } from "./memory_store.ts";
import {
  type Exec,
  reuseHint,
  type SearchFilters,
  searchRegistry,
} from "./registry_search.ts";
import { createServices } from "./services.ts";

const AT = "2026-11-30T09:00:00.000Z";
const ANY: SearchFilters = { label: "", contentType: "", licensed: false };

function row(name: string, labels: string[] = [], description = "") {
  return { name, description, labels, contentTypes: ["workflows"] };
}

/** A fake swamp that answers every search with these rows, and says what it was asked. */
function registryWith(rows: unknown[], code = 0) {
  const calls: string[][] = [];
  const exec: Exec = (args) => {
    calls.push(args);
    return Promise.resolve({
      code,
      stdout: JSON.stringify({ query: args[2], extensions: rows }),
      stderr: "",
    });
  };
  return { exec, calls };
}

describe("searching the registry for a request", () => {
  it("searches for the content words, with only the filters that are set", async () => {
    const { exec, calls } = registryWith([]);
    await searchRegistry(
      "How many open issues does my repo have?",
      exec,
      { label: "github", contentType: "workflows", licensed: true },
      AT,
    );
    await searchRegistry("list stale branches", exec, ANY, AT);
    expect(calls).toEqual([
      [
        "extension",
        "search",
        "open issues repo",
        "--label",
        "github",
        "--content-type",
        "workflows",
        "--licensed",
        "--json",
      ],
      ["extension", "search", "stale branches", "--json"],
    ]);
  });

  it("keeps the first three it finds, once each, with their labels", async () => {
    const { exec } = registryWith([
      row("@a/one", ["github"], "First"),
      row("@a/one"),
      { description: "no name" },
      row("@b/two"),
      row("@c/three"),
      row("@d/four"),
    ]);
    const search = await searchRegistry("stale branches", exec, ANY, AT);
    expect(search).toMatchObject({ query: "stale branches", ok: true });
    expect(search.found).toEqual([
      { name: "@a/one", description: "First", labels: ["github"] },
      { name: "@b/two", description: "", labels: [] },
      { name: "@c/three", description: "", labels: [] },
    ]);
  });

  it("records a failed search, or one with nothing to search for, with no hint and no candidates", async () => {
    const failed = await searchRegistry(
      "stale branches",
      registryWith([row("@a/one")], 1).exec,
      ANY,
      AT,
    );
    expect(failed).toMatchObject({ ok: false, found: [], hint: null });
    const thrown = await searchRegistry(
      "stale branches",
      () => Promise.reject(new Error("no swamp")),
      ANY,
      AT,
    );
    expect(thrown).toMatchObject({ ok: false, found: [], hint: null });
    const { exec, calls } = registryWith([row("@a/one")]);
    const empty = await searchRegistry("what is it", exec, ANY, AT);
    expect(empty).toMatchObject({ query: "", ok: false, hint: null });
    expect(calls).toEqual([]);
  });
});

describe("the reuse, smoosh or create hint", () => {
  it("suggests reuse when an extension already ships puddlerouter recipes", () => {
    const hint = reuseHint([
      { name: "@x/tools", description: "", labels: [] },
      {
        name: "@x/recipes",
        description: "",
        labels: ["github", "puddlerouter-recipe"],
      },
    ]);
    expect(hint).toMatchObject({ suggestion: "reuse", verdicts: ["done"] });
    expect(hint.reason).toContain("@x/recipes");
  });

  it("suggests smoosh with the Factory verdicts for our own extensions or someone else's", () => {
    const found = (name: string) => ({ name, description: "", labels: [] });
    expect(reuseHint([found("@puddleworks/stock")]).verdicts).toEqual([
      "recipe-in-our-extension",
      "workflow-in-our-extension",
    ]);
    expect(reuseHint([found("@puddleworksx/stock")])).toMatchObject({
      suggestion: "smoosh",
      verdicts: ["recipe-in-pack", "workflow-app"],
    });
  });

  it("suggests create when nothing was found", () => {
    expect(reuseHint([])).toMatchObject({
      suggestion: "create",
      verdicts: ["build-functionality"],
    });
  });
});

describe("logging a request with a registry search", () => {
  async function setup() {
    const store = new MemoryStore();
    const searched: string[] = [];
    const services = createServices({
      store,
      clock: () => AT,
      newId: () => crypto.randomUUID(),
      appUrl: "http://127.0.0.1:3002",
      searchRegistry: (text, at) => {
        searched.push(text);
        return searchRegistry(
          text,
          registryWith([row("@b/stock"), row("@a/given")]).exec,
          ANY,
          at,
        );
      },
    });
    await services.addPerson({
      email: "olive@example.com",
      name: "Olive Owner",
      builder: false,
    });
    return { services, searched };
  }

  it("searches for the phrase it was asked as, and adds what it finds after the candidates given", async () => {
    const { services, searched } = await setup();
    const { stored } = await services.create("olive@example.com", {
      title: "Recipe wanted: stock",
      initialDescription: "",
      phrase: "what stock should I order",
      candidateExtensions: ["@a/given"],
    });
    expect(searched).toEqual(["what stock should I order"]);
    expect(stored.request.specifications[0].content.recipe?.candidateExtensions)
      .toEqual(["@a/given", "@b/stock"]);
    expect(stored.request.registrySearch).toMatchObject({
      query: "stock should order",
      ok: true,
      hint: { suggestion: "smoosh" },
    });
  });

  it("searches a request with no phrase, such as a capture: turn or Dredge intake, by its title", async () => {
    const { services, searched } = await setup();
    const { stored } = await services.create("olive@example.com", {
      title: "Weekly stock counts",
      initialDescription: "We copy counts from paper every Friday.",
    });
    expect(searched).toEqual(["Weekly stock counts"]);
    expect(stored.request.specifications[0].content.recipe?.candidateExtensions)
      .toEqual(["@b/stock", "@a/given"]);
  });

  it("doesn't search again when a retry gives back the same request", async () => {
    const { services, searched } = await setup();
    const input = { title: "Stock counts", initialDescription: "" };
    await services.create("olive@example.com", input, "turn-1");
    const again = await services.create("olive@example.com", input, "turn-1");
    expect(again.created).toBe(false);
    expect(searched).toEqual(["Stock counts"]);
  });
});
