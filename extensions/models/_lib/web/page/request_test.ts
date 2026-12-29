// The request page's "In the registry" section: what Search found, each
// candidate's adoption barriers, and searches saved before Search was its own
// component. And the build's published recipe, or recipes.
import { renderToString } from "npm:preact-render-to-string@6.8.2";
import { h } from "preact";
import { describe, expect, it } from "../../domain/test_bdd.ts";
import {
  agreedRequest,
  builder,
  discussingRequest,
  draftRequest,
  goodSpec,
  releasingResult,
} from "../../domain/test_fixtures.ts";
import {
  type BuildResult,
  editSpecification,
  recordBuildResult,
  type RegistrySearch,
  type Request,
  type SpecificationContent,
} from "../../domain/index.ts";
import { toWebRequest } from "../../capture/views.ts";
import { RequestPage } from "./request.ts";

const AT = "2026-12-01T09:00:00.000Z";

function page(registrySearch: RegistrySearch): string {
  return pageOf({ ...draftRequest(), registrySearch });
}

function pageOf(request: Request): string {
  const web = toWebRequest({
    request,
    version: 1,
    idempotencyKeys: [],
    before: null,
    legacy: null,
    number: 1,
  });
  return renderToString(h(RequestPage, { request: web }));
}

function built(result: BuildResult): string {
  return pageOf(recordBuildResult(agreedRequest(), builder, result, AT));
}

describe("the request page's registry section", () => {
  it("lists each candidate's barriers, and marks your organisation's", () => {
    const html = page({
      format: "puddleworks.dev/search-result/v1",
      ref: "capture:r-1",
      query: "stale branches",
      scope: { collectives: ["acme"], registry: true },
      filters: { label: "", contentType: "", licensed: false },
      searchedAt: AT,
      ok: true,
      found: [
        {
          name: "@acme/stale",
          description: "Ours",
          labels: [],
          fromCollective: true,
          version: "1.0.0",
          facts: null,
          barriers: [],
        },
        {
          name: "@pub/branches",
          description: "Theirs",
          labels: [],
          fromCollective: false,
          version: "2.0.0",
          facts: null,
          barriers: [
            { key: "licence", text: "No licence in the registry." },
            { key: "score", text: "The score is below 80." },
          ],
        },
      ],
      hint: { suggestion: "smoosh", verdicts: [], reason: "One may fit." },
    });
    expect(html).toContain("In the registry");
    expect(html).toContain("@acme/stale");
    expect(html).toContain("your organisation");
    expect(html).toContain("No licence in the registry.");
    expect(html).toContain("The score is below 80.");
    expect(html).toContain("@pub/branches");
  });

  it("says Search couldn't be asked when it didn't run, rather than that it found nothing", () => {
    const html = page({
      format: "puddleworks.dev/search-result/v1",
      ref: "capture:r-1",
      query: "stale branches",
      filters: { label: "", contentType: "", licensed: false },
      searchedAt: AT,
      ok: false,
      found: [],
      hint: null,
    });
    expect(html).toContain("Search couldn't be asked");
    expect(html.includes("found nothing")).toBe(false);
  });

  it("shows nothing about Search when it isn't set up", () => {
    const html = page({
      format: "puddleworks.dev/search-result/v1",
      ref: "capture:r-1",
      query: "stale branches",
      filters: { label: "", contentType: "", licensed: false },
      searchedAt: AT,
      ok: false,
      setUp: false,
      found: [],
      hint: null,
    });
    expect(html.includes("In the registry")).toBe(false);
    expect(html.includes("Search couldn")).toBe(false);
    expect(html).toContain("done today");
  });

  it("says there may have been no words to search for when Search answers ok: false with no query", () => {
    const html = page({
      format: "puddleworks.dev/search-result/v1",
      ref: "capture:r-1",
      query: "",
      scope: { collectives: [], registry: true },
      filters: { label: "", contentType: "", licensed: false },
      searchedAt: AT,
      ok: false,
      found: [],
      hint: null,
    });
    expect(html).toContain(
      "Search couldn't be asked or couldn't search",
    );
    expect(html).toContain("there were no words to search for");
    expect(html.includes("found nothing")).toBe(false);
  });

  it("says Search found nothing to go on when it ran and gave no hint", () => {
    const html = page({
      query: "",
      filters: { label: "", contentType: "", licensed: false },
      searchedAt: AT,
      ok: true,
      found: [],
      hint: null,
    });
    expect(html).toContain("Search found nothing to go on");
  });

  it("still shows a search saved before Search was its own component", () => {
    const html = page({
      query: "stale branches",
      filters: { label: "", contentType: "", licensed: true },
      searchedAt: AT,
      ok: true,
      found: [{ name: "@a/one", description: "First", labels: [] }],
      hint: { suggestion: "smoosh", verdicts: [], reason: "One may fit." },
    });
    expect(html).toContain("@a/one");
    expect(html).toContain("One may fit.");
    expect(html.includes("your organisation")).toBe(false);
  });
});

describe("the request page's build", () => {
  it("shows the published recipe's id and its answer when there is nothing to show", () => {
    const html = built(releasingResult());
    expect(html).toContain("<code>stock-counts</code>");
    expect(html).toContain("Nothing needs ordering.");
  });

  it("shows each of several published recipes, with its id and its answer when there is nothing to show", () => {
    const { recipe: _, ...rest } = releasingResult();
    const html = built({
      ...rest,
      recipes: [
        { id: "pick-up", phrases: ["a"], empty: "Nothing to pick up." },
        { id: "hand", phrases: ["b"], empty: "Nothing to hand on." },
      ],
    });
    expect(html).toContain("Recipes");
    expect(html).toContain("<code>pick-up</code>");
    expect(html).toContain("Nothing to pick up.");
    expect(html).toContain("<code>hand</code>");
    expect(html).toContain("Nothing to hand on.");
  });
});

describe("the request page's asked count (#151)", () => {
  it("counts the request and its requesters, and names them", () => {
    const requester = (name: string, sourceRef: string) => ({
      name,
      email: null,
      sourceRef,
      note: "",
      addedBy: builder.userId,
      addedAt: AT,
    });
    const html = pageOf({
      ...draftRequest(),
      requesters: [requester("Payments", "h:1"), requester("Data", "h:2")],
    });
    expect(html).toContain("Asked 3 times: also by Payments, Data");
    expect(pageOf(draftRequest())).not.toContain("Asked ");
  });
});

describe("the request page's spec", () => {
  const withChange = (change?: SpecificationContent["change"]) => {
    const request = discussingRequest();
    const spec = { ...goodSpec, ...(change && { change }) };
    return pageOf(editSpecification(request, builder, spec, [], AT));
  };

  it("says when it updates a published extension, and which", () => {
    const html = withChange({
      kind: "update",
      extension: "@puddleworks/stock",
    });
    expect(html).toContain("<h3>New or an update</h3>");
    expect(html).toContain("It updates the published @puddleworks/stock.");
  });

  it("says when it builds a new extension", () => {
    expect(withChange({ kind: "new" })).toContain(
      "It builds a new extension.",
    );
  });

  it("says nothing when the spec doesn't, rather than calling it new", () => {
    const html = withChange();
    expect(html).not.toContain("New or an update");
    expect(html).not.toContain("new extension");
  });
});
