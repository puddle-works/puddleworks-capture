// The request page's "In the registry" section: what Search found, each
// candidate's adoption barriers, and searches saved before Search was its own
// component.
import { renderToString } from "npm:preact-render-to-string@6.8.2";
import { h } from "preact";
import { describe, expect, it } from "../../domain/test_bdd.ts";
import { draftRequest } from "../../domain/test_fixtures.ts";
import type { RegistrySearch } from "../../domain/index.ts";
import { toWebRequest } from "../../capture/views.ts";
import { RequestPage } from "./request.ts";

const AT = "2026-12-01T09:00:00.000Z";

function page(registrySearch: RegistrySearch): string {
  const request = toWebRequest({
    request: { ...draftRequest(), registrySearch },
    version: 1,
    idempotencyKeys: [],
    before: null,
    legacy: null,
    number: 1,
  });
  return renderToString(h(RequestPage, { request }));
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
