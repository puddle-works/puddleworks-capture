// What a batch saves while it runs, with a clock the test moves.
import { assert, assertEquals } from "@std/assert";
import type { BatchRun } from "../domain/index.ts";
import {
  builder,
  discussingRequest,
  draftRequest,
  owner,
} from "../domain/test_fixtures.ts";
import { runBatch } from "./batch.ts";
import type { BatchAction } from "./batch_file.ts";
import { MemoryStore } from "./memory_store.ts";
import type { Stored } from "./ports.ts";
import { createServices } from "./services.ts";

const stored = (request: Stored["request"], number: number): Stored => ({
  request,
  version: 1,
  idempotencyKeys: [],
  before: null,
  legacy: null,
  number,
});

/** Runs two joins, on a hidden draft and an open request, `ms` apart. */
async function saves(ms: number): Promise<BatchRun[]> {
  const store = new MemoryStore();
  await store.savePerson(owner);
  await store.savePerson(builder);
  const hidden = { ...draftRequest(), id: "hidden", title: "Secret plan" };
  await store.saveRequest(stored(hidden, 1));
  await store.saveRequest(stored({ ...discussingRequest(), id: "open" }, 2));
  let now = Date.parse("2026-12-22T10:00:00.000Z");
  const clock = () => new Date(now += ms).toISOString();
  const seen: BatchRun[] = [];
  await runBatch({
    name: "b.json",
    actions: [1, 2].map((n): BatchAction => ({
      request: String(n),
      action: "join_request",
    })),
  }, {
    services: createServices({
      store,
      clock,
      newId: () => crypto.randomUUID(),
      appUrl: "http://127.0.0.1:3002",
    }),
    person: builder,
    requests: await store.allRequests(),
    save: (run) => Promise.resolve(void seen.push(structuredClone(run))),
    // Nothing is done to a hidden request, so it isn't read back: an error
    // from reading it could name it.
    readBack: (id) => {
      assert(id !== "hidden", "read a hidden request back");
      return store.getRequest(id);
    },
    clock,
  });
  return seen;
}

Deno.test("a slow batch is saved as it goes, a quick one at its start and end", async () => {
  const slow = await saves(1_000);
  assertEquals(slow.map((r) => r.counts.notRun), [2, 1, 0, 0]);
  assertEquals(slow.map((r) => r.finishedAt === null), [
    true,
    true,
    true,
    false,
  ]);
  assertEquals((await saves(1)).length, 2);
});

Deno.test("no save holds anything of a draft the person can't read", async () => {
  for (const run of await saves(1_000)) {
    const text = JSON.stringify(run);
    assert(!/Secret plan|hidden|"draft"/.test(text), text);
  }
});

Deno.test("a save or a read-back that fails stops the run, with a true record", async () => {
  for (const broken of ["save", "readBack"]) {
    const store = new MemoryStore();
    await store.savePerson(owner);
    for (const n of [1, 2, 3]) {
      await store.saveRequest(
        stored({ ...draftRequest(), id: `r${n}`, title: `Need ${n}` }, n),
      );
    }
    let now = Date.parse("2026-12-22T10:00:00.000Z");
    const clock = () => new Date(now += 1_000).toISOString();
    const seen: BatchRun[] = [];
    let calls = 0;
    let message = "";
    try {
      await runBatch({
        name: "b.json",
        actions: [1, 2, 3].map((n): BatchAction => ({
          request: String(n),
          action: "withdraw",
          reason: "",
        })),
      }, {
        services: createServices({
          store,
          clock,
          newId: () => crypto.randomUUID(),
          appUrl: "http://127.0.0.1:3002",
        }),
        person: owner,
        requests: await store.allRequests(),
        save: (run) =>
          broken === "save" && ++calls === 2
            ? Promise.reject(new Error("disk full"))
            : Promise.resolve(void seen.push(structuredClone(run))),
        readBack: (id) =>
          broken === "readBack" && id === "r2"
            ? Promise.reject(new Error("disk full"))
            : store.getRequest(id),
        clock,
      });
    } catch (e) {
      message = (e as Error).message;
    }
    assertEquals(message, "disk full", broken);
    const last = seen.at(-1)!;
    assertEquals(last.stopped, "disk full", broken);
    assert(last.finishedAt !== null, broken);
    assertEquals(
      [last.counts.done, last.counts.notRun],
      broken === "save" ? [1, 2] : [3, 0],
    );
    assertEquals(
      last.requests.map((r) => r.actual),
      broken === "save"
        ? ["withdrawn", "draft", "draft"]
        : ["withdrawn", null, "withdrawn"],
    );
  }
});
