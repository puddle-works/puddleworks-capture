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
    readBack: (id) => store.getRequest(id),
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
