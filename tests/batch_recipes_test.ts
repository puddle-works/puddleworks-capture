// Capture ships two puddlerouter recipes on the last batch run (request #103):
// "show the last capture triage run" and "show failures in the last capture
// triage run", both answered by batch_latest from the stored run, with no
// model call; and @puddleworks/capture-triage, which runs a batch.
import { assert, assertEquals } from "@std/assert";
import { join } from "@std/path";

const root = join(import.meta.dirname!, "..");
const read = (path: string) => Deno.readTextFileSync(join(root, path));
const manifest = read("manifest.yaml");
const step = (text: string) => text.split("\n        task:\n")[1].trimEnd();

const load = (show: string, file: string) => {
  const text = read(`workflows/${file}`);
  const tag = /^ {2}puddlerouterRecipe: '(.*)'$/m.exec(text)?.[1] ?? "";
  const recipe = JSON.parse(tag.replaceAll("''", "'"));
  const pattern = new RegExp(`^(?:${recipe.pattern})$`, "i");
  return { show, file, text, recipe, pattern };
};
const RECIPES = [
  load("run", "workflow-capture-triage-latest.yaml"),
  load("failures", "workflow-capture-triage-failures.yaml"),
];
const [latest, failures] = RECIPES;
const hits = (turn: string) =>
  RECIPES.filter((r) => r.pattern.test(turn.trim().replace(/\s+/g, " ")))
    .map((r) => r.show);

Deno.test("the extension ships the batch workflow and both recipes", () => {
  for (
    const f of [
      "workflow-capture-triage.yaml",
      ...RECIPES.map((r) => r.file),
    ]
  ) {
    assert(manifest.includes(`\n  - ${f}\n`), f);
  }
});

Deno.test("each agreed phrase, and small variants, reaches its own recipe", () => {
  for (const end of ["", ".", "?", "!"]) {
    assertEquals(hits(`show the last capture triage run${end}`), ["run"]);
    assertEquals(hits(`Show me the last Capture triage run${end}`), ["run"]);
    assertEquals(hits(`show failures in the last capture triage run${end}`), [
      "failures",
    ]);
    assertEquals(
      hits(`show me the failures in the last capture triage run${end}`),
      ["failures"],
    );
  }
});

Deno.test("other turns are left alone", () => {
  for (
    const turn of [
      "run the last capture triage run",
      "show the last capture triage run again and fix it",
      "show the last capture triage",
      "show the last weekly triage run",
      "run capture triage",
      "fix failures in the last capture triage run",
      "show failures in the last run",
      "show the last 5 capture triage runs",
    ]
  ) assertEquals(hits(turn), [], turn);
});

Deno.test("both recipes call only batch_latest, with what to show fixed (AC6)", () => {
  for (const r of RECIPES) {
    assertEquals(r.text.match(/^ {6}- name: /gm)?.length, 1);
    assertEquals(
      step(r.text),
      [
        "          type: model_method",
        "          modelIdOrName: capture",
        "          methodName: batch_latest",
        "          inputs:",
        `            show: ${r.show}`,
      ].join("\n"),
    );
    assertEquals(r.recipe.extension, "@puddleworks/capture/requests");
    assertEquals(r.recipe.inputs, {});
    assertEquals(r.recipe.requester, undefined);
    assertEquals(r.recipe.dataName, `batch-answer-${r.show}`);
    assertEquals(r.recipe.each, { path: "items", line: "{text}" });
    assertEquals(r.recipe.template, "{lines}");
    assertEquals(
      r.recipe.empty,
      "No capture triage run has been recorded yet.",
    );
    assertEquals(r.recipe.source, {
      url:
        "http://127.0.0.1:3002/requests/ae6315d5-e7e7-452e-b47c-c174f734fa1e",
      version: 2,
    });
  }
  assert(latest.recipe.id !== failures.recipe.id);
});

Deno.test("the batch workflow needs a file and who is acting, and is no recipe", () => {
  const text = read("workflows/workflow-capture-triage.yaml");
  assert(!text.includes("puddlerouterRecipe:"));
  assert(/^ {2}required:\n {4}- as\n {4}- batch$/m.test(text));
  assertEquals(
    step(text),
    [
      "          type: model_method",
      "          modelIdOrName: capture",
      "          methodName: run_batch",
      "          inputs:",
      "            as: ${{ inputs.as }}",
      "            batch: ${{ inputs.batch }}",
    ].join("\n"),
  );
});

Deno.test("the README says how to have the recipes answer without asking first", () => {
  assert(
    read("README.md").includes(
      'reads:\n  - "@puddleworks/capture/requests batch_latest"\n',
    ),
  );
});
