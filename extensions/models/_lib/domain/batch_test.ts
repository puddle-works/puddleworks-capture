// The two answers about a batch run, from its stored record alone.
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { batchAnswer, type BatchRun, expectedState } from "./batch.ts";

const action = (position: number, more = {}): BatchRun["actions"][number] => ({
  position,
  request: String(position),
  id: `id-${position}`,
  number: position,
  title: `Need ${position}`,
  action: "submit",
  outcome: "done",
  reason: null,
  ...more,
});
const request = (n: number, more = {}): BatchRun["requests"][number] => ({
  request: String(n),
  id: `id-${n}`,
  number: n,
  title: `Need ${n}`,
  before: "draft",
  expected: "discussing",
  actual: "discussing",
  ...more,
});
const run = (more: Partial<BatchRun> = {}): BatchRun => ({
  format: "puddleworks.dev/capture-batch-run/v1",
  batch: "b.json",
  ranAs: "olive@example.com",
  startedAt: "2026-12-22T17:20:31.000Z",
  finishedAt: "2026-12-22T17:20:33.000Z",
  stopped: null,
  counts: { done: 1, skipped: 0, failed: 0, notRun: 0 },
  actions: [action(1)],
  requests: [request(1)],
  ...more,
});

Deno.test("a run with no finish time isn't reported as finished", () => {
  const killed = run({
    finishedAt: null,
    counts: { done: 1, skipped: 0, failed: 0, notRun: 2 },
    actions: [
      action(1),
      action(2, { outcome: "not_run" }),
      action(3, { outcome: "not_run" }),
    ],
    requests: [1, 2, 3].map((n) => request(n, { actual: null })),
  });
  const text = batchAnswer(killed, "run").join("\n");
  assertStringIncludes(text, "still running, or was stopped part-way");
  assertStringIncludes(text, "2 not run yet");
  assert(!text.includes("Every request"), text);
  const failures = batchAnswer(killed, "failures");
  assertStringIncludes(failures[1], "#2 Need 2: submit not run yet");
  assertStringIncludes(failures[2], "#3 Need 3: submit not run yet");
  assert(!failures.join("\n").includes("No action failed"));
});

Deno.test("an unfinished run whose actions are all recorded still says so", () => {
  const text = batchAnswer(run({ finishedAt: null }), "failures").join("\n");
  assertStringIncludes(text, "still running, or was stopped part-way");
  assert(!text.includes("No action failed"), text);
});

Deno.test("at most 50 requests are listed, then how many more", () => {
  const n = 60;
  const long = run({
    counts: { done: 0, skipped: n, failed: 0, notRun: 0 },
    actions: Array.from(
      { length: n },
      (_, i) => action(i + 1, { outcome: "skipped", reason: "No." }),
    ),
    requests: Array.from(
      { length: n },
      (_, i) => request(i + 1, { actual: "draft" }),
    ),
  });
  for (const show of ["run", "failures"] as const) {
    const lines = batchAnswer(long, show);
    assertEquals(lines.filter((l) => l.startsWith("#")).length, 50);
    assertEquals(lines.at(-1), "and 10 more");
  }
});

Deno.test("titles and reasons can't add lines or control characters", () => {
  const nasty = "A\nB\u001b[31mC\u2028D\u202eE";
  const lines = batchAnswer(
    run({
      batch: "b\n.json",
      actions: [action(1, { outcome: "failed", reason: nasty, title: nasty })],
      requests: [request(1, { title: nasty, actual: "draft" })],
      counts: { done: 0, skipped: 0, failed: 1, notRun: 0 },
    }),
    "failures",
  ).concat(
    batchAnswer(
      run({ requests: [request(1, { title: nasty, actual: "draft" })] }),
      "run",
    ),
  );
  // deno-lint-ignore no-control-regex
  for (const l of lines) assert(!/[\u0000-\u001f\u2028\u202e]/.test(l), l);
});

Deno.test("the expected state is where the last state-changing action leads", () => {
  assertEquals(
    expectedState(["submit", "propose"], "draft"),
    "ready_for_agreement",
  );
  assertEquals(
    expectedState(["propose", "edit_details"], "draft"),
    "ready_for_agreement",
  );
  assertEquals(
    expectedState(["edit_details", "join_request"], "discussing"),
    "discussing",
  );
  assertEquals(expectedState(["join_request"], null), "unchanged");
});
