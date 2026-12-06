// Capture ships three more puddlerouter recipes, one per status: "show me the
// latest 5 requests in Agreed in capture" answered from list_requests, for the
// desk's requester, with no model call (request #179). The recipe engine passes
// a captured piece to Capture unchanged and list_requests takes only its
// lower-case status values, so each status has its own recipe with the status
// fixed in its step, and only the count is captured. These tests hold each tag
// and step to what @puddleworks/recipes accepts.
import { assert, assertEquals, assertFalse } from "@std/assert";
import { join } from "@std/path";

const root = join(import.meta.dirname!, "..");
const read = (path: string) => Deno.readTextFileSync(join(root, path));
const manifest = read("manifest.yaml");
// The entries of one top-level list in manifest.yaml.
const listed = (key: string) =>
  (new RegExp(`^${key}:\\n((?:  - .*\\n)+)`, "m").exec(manifest)?.[1] ?? "")
    .split("\n").filter(Boolean).map((line) => line.slice(4));

interface Loaded {
  file: string;
  text: string;
  // deno-lint-ignore no-explicit-any
  recipe: any;
  pattern: RegExp;
}

function load(file: string): Loaded {
  const text = read(`workflows/${file}`);
  // The tag is one single-quoted YAML string holding the recipe as JSON.
  const tag = /^ {2}puddlerouterRecipe: '(.*)'$/m.exec(text)?.[1] ?? "";
  const recipe = JSON.parse(tag.replaceAll("''", "'"));
  // As @puddleworks/recipes compiles it: the whole turn, any case.
  const pattern = new RegExp(`^(?:${recipe.pattern})$`, "i");
  return { file, text, recipe, pattern };
}

// The turn as the engine matches it: trimmed, each run of spaces one space.
const count = (r: Loaded, turn: string) =>
  r.pattern.exec(turn.trim().replace(/\s+/g, " "))?.[1];

const STATUSES = [
  { status: "draft", word: "Draft" },
  { status: "discussing", word: "Discussing" },
  { status: "agreed", word: "Agreed" },
].map((s) => ({
  ...s,
  id: `capture-latest-${s.status}-requests`,
  ...load(`workflow-capture-latest-${s.status}-requests.yaml`),
}));
const byStatus = (status: string) => STATUSES.find((s) => s.status === status)!;
const lastRequests = load("workflow-capture-latest-requests.yaml");

const SOURCE = {
  url: "http://127.0.0.1:3002/requests/de60361e-01c4-4311-b62b-9bad20a660be",
  version: 2,
};

Deno.test("the extension ships each status recipe and stays a recipe pack", () => {
  for (const s of STATUSES) {
    assert(listed("workflows").includes(s.file), s.file);
  }
  assert(listed("labels").includes("puddlerouter-recipe"));
  // Capture has write methods, so it never claims to only read.
  assertFalse(listed("labels").includes("effects-read"));
});

Deno.test("the agreed phrases are answered with their count (R1, AC2)", () => {
  assertEquals(
    count(
      byStatus("agreed"),
      "show me the latest 5 requests in Agreed in capture",
    ),
    "5",
  );
  assertEquals(
    count(
      byStatus("discussing"),
      "show me the latest 10 requests in Discussing in capture",
    ),
    "10",
  );
});

Deno.test("the status is matched in any case (AC7)", () => {
  for (const s of STATUSES) {
    for (const word of [s.word, s.status, s.status.toUpperCase()]) {
      assertEquals(
        count(s, `show me the latest 5 requests in ${word} in capture`),
        "5",
        `${s.id}: ${word}`,
      );
    }
  }
});

Deno.test("each recipe takes the phrase's variants and a count of 1 to 20", () => {
  for (const s of STATUSES) {
    const w = s.word;
    for (
      const [turn, n] of [
        [`show me the latest 1 requests in ${w} in capture`, "1"],
        [`show me the latest 20 requests in ${w} in capture`, "20"],
        [`list the last 3 requests in ${w} in capture`, "3"],
        [`give me latest 7 items in ${w} in Capture?`, "7"],
        [`what are the recent 12 things in ${w} in capture.`, "12"],
        [`show the most recent 4 requests in ${w} in capture!`, "4"],
        [`latest 9 requests in ${w} in capture`, "9"],
        [`  Show me the latest 15 requests in ${w} in capture  `, "15"],
        [`show me  the latest 6 requests in\t${w} in capture`, "6"],
      ]
    ) {
      assertEquals(count(s, turn), n, `${s.id}: ${turn}`);
    }
  }
});

Deno.test("each recipe leaves other turns alone (AC5)", () => {
  for (const s of STATUSES) {
    const w = s.word;
    for (
      const turn of [
        `show me the latest 0 requests in ${w} in capture`,
        `show me the latest 21 requests in ${w} in capture`,
        `show me the latest 05 requests in ${w} in capture`,
        `show me the latest five requests in ${w} in capture`,
        `show me the latest requests in ${w} in capture`,
        `show me the latest 5 requests in ${w}`,
        `show me the latest 5 requests in ${w} in capture code`,
        `delete the latest 5 requests in ${w} in capture`,
        `show me the latest 5 requests in capture`,
      ]
    ) {
      assertEquals(count(s, turn), undefined, `${s.id}: ${turn}`);
    }
  }
});

Deno.test("a status the recipes do not cover matches none of them (AC5)", () => {
  const all = [...STATUSES, lastRequests];
  for (
    const word of [
      "Bogus",
      "Ready for agreement",
      "ready_for_agreement",
      "Building",
      "Released",
      "Withdrawn",
      "Declined",
      "Duplicate",
      "agreed or discussing",
      "Agreed.*",
    ]
  ) {
    const turn = `show me the latest 5 requests in ${word} in capture`;
    for (const r of all) {
      assertEquals(count(r, turn), undefined, `${r.file}: ${turn}`);
    }
  }
});

Deno.test("no turn is answered by two of Capture's recipes", () => {
  const all = [...STATUSES, lastRequests];
  const turns = [
    "last 5 things in capture",
    "show me the last 3 requests in capture",
    ...STATUSES.flatMap((s) => [
      `show me the latest 5 requests in ${s.word} in capture`,
      `last 3 things in ${s.status} in capture`,
    ]),
  ];
  for (const turn of turns) {
    const hits = all.filter((r) => count(r, turn) !== undefined);
    assertEquals(hits.length, 1, `${turn}: ${hits.map((r) => r.file)}`);
  }
  // In particular, capture-last-requests doesn't take the agreed phrases.
  assertEquals(
    count(lastRequests, "show me the latest 5 requests in Agreed in capture"),
    undefined,
  );
});

Deno.test("each recipe lists the requester's requests in its status, at most the count", () => {
  for (const s of STATUSES) {
    const r = s.recipe;
    assertEquals(r.id, s.id);
    assertEquals(r.extension, "@puddleworks/capture/requests");
    assertEquals(r.inputs, { max: { capture: 1, as: "int" } });
    assertEquals(r.requester, "as");
    // list_requests writes requests-<scope>-<status or all>.
    assertEquals(r.dataName, `requests-mine-${s.status}`);
    // One step, the method the recipe runs: the status fixed, lower case.
    assertEquals(s.text.match(/^ {6}- name: /gm)?.length, 1, s.file);
    assertEquals(
      s.text.split("\n        task:\n")[1].trimEnd(),
      [
        "          type: model_method",
        "          modelIdOrName: capture",
        "          methodName: list_requests",
        "          inputs:",
        "            scope: mine",
        `            status: ${s.status}`,
        "            max: ${{ inputs.max }}",
        "            as: ${{ inputs.as }}",
      ].join("\n"),
      s.file,
    );
    // The workflow's own max matches the recipe's: 1 to 20.
    assert(
      /^ {4}max:\n {6}type: integer\n {6}minimum: 1\n {6}maximum: 20$/m.test(
        s.text,
      ),
      s.file,
    );
  }
});

Deno.test("each answer shows number, title and last update, or the agreed empty answer (AC3, AC4)", () => {
  for (const s of STATUSES) {
    const r = s.recipe;
    assertEquals(r.each, {
      path: "items",
      line: "#{number} {title} (updated {updatedAt})",
    });
    assertEquals(r.template, `Latest {count} ${s.word} in Capture:\n{lines}`);
    assertEquals(r.empty, "No requests are in that status.");
    assertEquals(r.source, SOURCE);
  }
});
