// Where record_build_result's build result comes from: a file, an https URL
// or JSON given inline.
import { describe, expect, it } from "../domain/test_bdd.ts";
import { buildResult } from "../domain/test_fixtures.ts";
import { requestIdOf } from "../domain/index.ts";
import { appBuildResultProblem, readJsonInput } from "./build_result_input.ts";

const noFetch = () => Promise.reject(new Error("no network in this test"));

describe("which request a build result is for", () => {
  it("is the last /requests/<id> of its page, whatever comes before it", () => {
    for (
      const url of [
        "http://127.0.0.1:3002/requests/r-1",
        "https://capture.example.com/requests/r-1",
        "https://Capture.example.com:443/requests/r-1/",
        "https://capture.example.com/team/requests/r-1?tab=build#latest",
      ]
    ) {
      expect(requestIdOf(url)).toBe("r-1");
    }
    for (
      const url of [
        "https://elsewhere.example/r/1",
        "https://capture.example.com/requests/",
        "https://capture.example.com/requests/r-1/edit",
        "not a url",
      ]
    ) {
      expect(requestIdOf(url)).toBe(null);
    }
  });

  it("is the same for the app's check as for recording it", () => {
    const typed = (url: string) => JSON.stringify({ source: { url } });
    expect(
      appBuildResultProblem(
        typed("https://capture.example.com/requests/r-1?tab=build"),
        "r-1",
      ),
    ).toBe(null);
    expect(
      appBuildResultProblem(
        typed("https://capture.example.com/requests/r-1/edit"),
        "r-1",
      ),
    ).toBe(
      "That build result is for another request; record it from that request.",
    );
  });
});

describe("reading a build result to record", () => {
  it("takes an object as it is, and JSON text given inline", async () => {
    const result = buildResult();
    const deps = { repoDir: "/repo", fetch: noFetch };
    expect(await readJsonInput(result, deps)).toEqual(result);
    expect(await readJsonInput(` ${JSON.stringify(result)}`, deps))
      .toEqual(result);
  });

  it("reads a file relative to the repository, or by its full path", async () => {
    const dir = await Deno.makeTempDir();
    try {
      await Deno.writeTextFile(`${dir}/r.json`, JSON.stringify(buildResult()));
      const deps = { repoDir: dir, fetch: noFetch };
      expect(await readJsonInput("r.json", deps)).toEqual(
        buildResult(),
      );
      expect(await readJsonInput(`${dir}/r.json`, deps)).toEqual(
        buildResult(),
      );
      await expect.rejects(
        readJsonInput("missing.json", deps),
        expect.objectContaining({
          message: "There is no file missing.json in the repository.",
        }),
      );
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  });

  it("fetches an https URL, and refuses plain http", async () => {
    const asked: string[] = [];
    const fetch = (url: string) => {
      asked.push(url);
      return Promise.resolve(Response.json(buildResult()));
    };
    const url = "https://example.com/build-result.json";
    expect(await readJsonInput(url, { repoDir: "/repo", fetch }))
      .toEqual(buildResult());
    expect(asked).toEqual([url]);
    await expect.rejects(
      readJsonInput("http://example.com/r.json", {
        repoDir: "/repo",
        fetch,
      }),
      expect.objectContaining({
        message: "Fetch a build result over https, not http.",
      }),
    );
  });

  // The limits a fetch gets: a URL anyone on the people list can give must
  // not hold the run, and Capture's lock, or fill memory, or leave https.
  it("gives up on a URL that doesn't answer in time, before or during its answer", async () => {
    // Answers only when told to stop, as a real fetch does on its signal.
    const hang = (_url: string, init?: RequestInit) =>
      new Promise<Response>((_, reject) =>
        init?.signal?.addEventListener(
          "abort",
          () => reject(init.signal!.reason),
        )
      );
    const trickle = (_url: string, init?: RequestInit) =>
      Promise.resolve(
        new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(new TextEncoder().encode('{"a":'));
              init?.signal?.addEventListener("abort", () =>
                c.error(init.signal!.reason));
            },
          }),
        ),
      );
    for (const fetch of [hang, trickle]) {
      await expect.rejects(
        readJsonInput("https://example.com/r.json", {
          repoDir: "/repo",
          fetch,
          timeoutMs: 20,
        }),
        expect.objectContaining({
          message:
            "https://example.com/r.json didn't answer within 30 seconds, so nothing was read.",
        }),
      );
    }
  });

  it("refuses an answer over 1 MB, by its length or as it arrives", async () => {
    const big = "x".repeat(1_000_001);
    const said = () =>
      Promise.resolve(
        new Response("{}", { headers: { "content-length": "1000001" } }),
      );
    const sent = () =>
      Promise.resolve(
        new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(new TextEncoder().encode(big));
              c.close();
            },
          }),
        ),
      );
    for (const fetch of [said, sent]) {
      await expect.rejects(
        readJsonInput("https://example.com/r.json", {
          repoDir: "/repo",
          fetch,
        }),
        expect.objectContaining({
          message:
            "https://example.com/r.json answered with more than 1 MB, too much for a build result.",
        }),
      );
    }
  });

  it("follows redirects only while they stay on https, and only so many", async () => {
    const asked: string[] = [];
    const via =
      (to: Record<string, string>) => (url: string, init?: RequestInit) => {
        asked.push(url);
        expect(init?.redirect).toBe("manual");
        return Promise.resolve(
          to[url]
            ? new Response(null, {
              status: 302,
              headers: { location: to[url] },
            })
            : Response.json(buildResult()),
        );
      };
    expect(
      await readJsonInput("https://example.com/r.json", {
        repoDir: "/repo",
        fetch: via({ "https://example.com/r.json": "/builds/r.json" }),
      }),
    ).toEqual(buildResult());
    expect(asked).toEqual([
      "https://example.com/r.json",
      "https://example.com/builds/r.json",
    ]);
    asked.length = 0;
    await expect.rejects(
      readJsonInput("https://example.com/r.json", {
        repoDir: "/repo",
        fetch: via({
          "https://example.com/r.json": "http://example.com/r.json",
        }),
      }),
      expect.objectContaining({
        message:
          "https://example.com/r.json redirected to http://example.com/r.json; a build result is fetched over https only.",
      }),
    );
    // Nothing is asked of the http address.
    expect(asked).toEqual(["https://example.com/r.json"]);
    const loop = Object.fromEntries(
      Array.from({ length: 10 }, (_, i) => [
        `https://example.com/${i}`,
        `https://example.com/${i + 1}`,
      ]),
    );
    await expect.rejects(
      readJsonInput("https://example.com/0", {
        repoDir: "/repo",
        fetch: via(loop),
      }),
      expect.objectContaining({
        message: "https://example.com/0 redirected more than 5 times.",
      }),
    );
  });

  it("says a fetched answer isn't JSON without quoting it", async () => {
    const secret = "<html>session=abc123</html>";
    const error = await readJsonInput("https://example.com/r.json", {
      repoDir: "/repo",
      fetch: () => Promise.resolve(new Response(secret)),
    }).catch((e) => e as Error);
    expect((error as Error).message).toBe(
      "https://example.com/r.json didn't answer with JSON, so it isn't a build result.",
    );
    for (const part of ["html", "session", "abc123"]) {
      expect((error as Error).message.includes(part)).toBe(false);
    }
  });

  it("says when a URL doesn't answer with one", async () => {
    const fetch = () => Promise.resolve(new Response("gone", { status: 404 }));
    await expect.rejects(
      readJsonInput("https://example.com/r.json", {
        repoDir: "/repo",
        fetch,
      }),
      expect.objectContaining({
        message: "https://example.com/r.json answered 404, not a build result.",
      }),
    );
  });

  it("says when what it read isn't JSON", async () => {
    await expect.rejects(
      readJsonInput("{not json", { repoDir: "/repo", fetch: noFetch }),
      expect.objectContaining({
        message: expect.stringContaining("The build result isn't JSON"),
      }),
    );
  });
});
