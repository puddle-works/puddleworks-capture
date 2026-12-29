// Capture ships ten puddlerouter recipes that count requests (#925): "how many
// requests are in draft" for each of the nine stages, and "how many requests
// are in each stage", answered from count_requests for the desk's requester
// with no model call. The recipe engine passes a captured piece unchanged and
// takes only an int, a repo or a word, so "ready for agreement" can't be
// captured: each stage has its own recipe with the stage fixed in its step.
// These tests hold each tag and step to what @puddleworks/recipes accepts, and
// render each answer by the engine's rules.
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
const matches = (r: Loaded, turn: string) =>
  r.pattern.test(turn.trim().replace(/\s+/g, " "));

// What the engine shows (@puddleworks/recipes models/_lib/config.ts): each
// `{path}` filled from the data, the `each` list's lines (20 at most), and
// `empty` when that list is empty.
function pick(value: unknown, path: string): unknown {
  let v = value;
  for (const key of path.split(".")) {
    if (typeof v !== "object" || v === null) return undefined;
    v = (v as Record<string, unknown>)[key];
  }
  return v;
}
const fill = (template: string, data: unknown) =>
  template.replace(/\{([\w.]+)\}/g, (_whole, path) => {
    const v = pick(data, path);
    return v === undefined || v === null ? "" : String(v);
  });
// deno-lint-ignore no-explicit-any
function render(recipe: any, attrs: Record<string, unknown>): string {
  let lines = "";
  let count = 0;
  if (recipe.each) {
    const items = pick(attrs, recipe.each.path);
    const list = Array.isArray(items) ? items : [];
    count = list.length;
    if (count === 0 && recipe.empty !== undefined) return recipe.empty;
    lines = list.slice(0, 20).map((item) => fill(recipe.each.line, item))
      .concat(count > 20 ? [`… and ${count - 20} more`] : []).join("\n");
  }
  return fill(recipe.template, { ...attrs, count, lines });
}

const STAGES = [
  ["draft", "Draft"],
  ["discussing", "Discussing"],
  ["ready_for_agreement", "Ready for agreement"],
  ["agreed", "Agreed"],
  ["building", "Building"],
  ["released", "Released"],
  ["withdrawn", "Withdrawn"],
  ["declined", "Declined"],
  ["duplicate", "Duplicate"],
] as const;
type Stage = (typeof STAGES)[number][0];

const slug = (stage: string) => stage.replaceAll("_", "-");
const ONE = STAGES.map(([stage, name]) => ({
  stage,
  name,
  words: name.toLowerCase(),
  id: `capture-count-${slug(stage)}-requests`,
  ...load(`workflow-capture-count-${slug(stage)}-requests.yaml`),
}));
const byStage = (stage: Stage) => ONE.find((r) => r.stage === stage)!;
const EACH = {
  id: "capture-count-requests-by-stage",
  ...load("workflow-capture-count-requests-by-stage.yaml"),
};
const NEW = [...ONE, EACH];

// Capture's recipes from before #925, which must keep their answers (R8).
const OLD = [
  "workflow-capture-latest-requests.yaml",
  "workflow-capture-latest-draft-requests.yaml",
  "workflow-capture-latest-discussing-requests.yaml",
  "workflow-capture-latest-agreed-requests.yaml",
  "workflow-capture-triage-latest.yaml",
  "workflow-capture-triage-failures.yaml",
].map(load);
const OLD_PHRASES = [
  "last 5 things in capture",
  "show me the latest 5 requests in Agreed in capture",
  "show me the latest 10 requests in Discussing in capture",
  "show me the latest 5 requests in Draft in capture",
  "show the last capture triage run",
  "show failures in the last capture triage run",
];

// The data count_requests writes, as the method shapes it.
function counted(figures: Partial<Record<Stage, number>>, stage?: Stage) {
  const stages = STAGES
    .filter(([s]) => stage === undefined || s === stage)
    .map(([s, name]) => ({ stage: s, name, requests: figures[s] ?? 0 }));
  return {
    format: "puddleworks.dev/capture-request-count/v1",
    viewer: "olive@example.com",
    scope: "mine",
    stage: stage ?? null,
    total: stages.reduce((sum, s) => sum + s.requests, 0),
    stages,
    nonEmpty: stages.filter((s) => s.requests > 0),
    countedAt: "2026-12-29T12:00:00.000Z",
  };
}

const SOURCE = {
  url: "http://127.0.0.1:3002/requests/be7cdbb1-5929-45ba-8ec4-62651323b56d",
  version: 1,
};

// The agreed phrases, each with its answer in the agreed form. The figures
// are made up.
const EXAMPLES: [string, Stage, number, string][] = [
  ["how many requests are in draft", "draft", 12, "Draft in Capture: 12"],
  [
    "how many requests are in discussing",
    "discussing",
    3,
    "Discussing in Capture: 3",
  ],
  [
    "how many requests are in ready for agreement",
    "ready_for_agreement",
    6,
    "Ready for agreement in Capture: 6",
  ],
  ["how many requests are in agreed", "agreed", 7, "Agreed in Capture: 7"],
  [
    "how many requests are in building",
    "building",
    4,
    "Building in Capture: 4",
  ],
  [
    "how many requests are in released",
    "released",
    21,
    "Released in Capture: 21",
  ],
  [
    "how many requests are in withdrawn",
    "withdrawn",
    9,
    "Withdrawn in Capture: 9",
  ],
  [
    "how many requests are in declined",
    "declined",
    1,
    "Declined in Capture: 1",
  ],
  [
    "how many requests are in duplicate",
    "duplicate",
    30,
    "Duplicate in Capture: 30",
  ],
];
const EACH_PHRASE = "how many requests are in each stage";
const EACH_FIGURES = {
  draft: 12,
  discussing: 3,
  agreed: 7,
  building: 4,
  released: 21,
  withdrawn: 9,
  duplicate: 30,
};
const EACH_ANSWER =
  "Requests in Capture by stage:\nDraft: 12\nDiscussing: 3\nReady for agreement: 0\nAgreed: 7\nBuilding: 4\nReleased: 21\nWithdrawn: 9\nDeclined: 0\nDuplicate: 30";

/** Every Capture recipe a turn matches. */
const hits = (turn: string) =>
  [...NEW, ...OLD].filter((r) => matches(r, turn)).map((r) => r.recipe.id);

Deno.test("the extension ships the ten count recipes and stays a recipe pack", () => {
  for (const r of NEW) assert(listed("workflows").includes(r.file), r.file);
  assert(listed("labels").includes("puddlerouter-recipe"));
  // Capture has write methods, so it never claims to only read.
  assertFalse(listed("labels").includes("effects-read"));
});

Deno.test("each agreed phrase is answered by its own recipe, as the example shows (R1, R2)", () => {
  for (const [phrase, stage, figure, answer] of EXAMPLES) {
    const r = byStage(stage);
    assertEquals(hits(phrase), [r.id], phrase);
    assertEquals(render(r.recipe, counted({ [stage]: figure }, stage)), answer);
  }
  assertEquals(hits(EACH_PHRASE), [EACH.id]);
  assertEquals(render(EACH.recipe, counted(EACH_FIGURES)), EACH_ANSWER);
});

Deno.test("a stage with none gives the agreed empty answer, and 0 among every stage (R4)", () => {
  for (const r of ONE) {
    assertEquals(
      render(r.recipe, counted({}, r.stage)),
      "No requests are in that stage.",
      r.id,
    );
  }
  const none = render(EACH.recipe, counted({}));
  assertEquals(none.split("\n").length, 10);
  for (const [, name] of STAGES) assert(none.includes(`\n${name}: 0`), name);
});

Deno.test("an exact count past list_requests' limit is shown whole (R3)", () => {
  assertEquals(
    render(
      byStage("duplicate").recipe,
      counted({ duplicate: 1200 }, "duplicate"),
    ),
    "Duplicate in Capture: 1200",
  );
  assert(
    render(EACH.recipe, counted({ duplicate: 1200 })).endsWith(
      "\nDuplicate: 1200",
    ),
  );
});

Deno.test("the agreed variants are matched, and other turns aren't (R7)", () => {
  assertEquals(hits("how many are in draft?"), [byStage("draft").id]);
  assertEquals(hits("How many requests are in Draft in Capture?"), [
    byStage("draft").id,
  ]);
  assertEquals(hits("how many requests are withdrawn"), [
    byStage("withdrawn").id,
  ]);
  for (const r of ONE) {
    for (
      const turn of [
        `how many requests are in ${r.words}`,
        `how many are in ${r.words}`,
        `how many requests are ${r.words}`,
        `how many are ${r.words}`,
        `how many requests are in ${r.words} in capture`,
        `HOW MANY REQUESTS ARE IN ${r.words.toUpperCase()}?`,
        `How many are ${r.name} in Capture?`,
        `  how many  requests are in ${r.words}  `,
      ]
    ) {
      assertEquals(hits(turn), [r.id], turn);
    }
  }
  for (
    const turn of [
      "how many are in each stage?",
      "How many requests are in each stage in Capture?",
      "how many requests are each stage",
    ]
  ) {
    assertEquals(hits(turn), [EACH.id], turn);
  }
  for (
    const turn of [
      "how many requests are in limbo",
      "how many requests are in draft in jira",
      "how many people are in draft",
      "how many requests",
      "how many requests are in",
      "how many requests are in draft or agreed",
      "how many requests are in ready_for_agreement",
      "how many requests are in every stage",
      "how many requests are in draft??",
      "list how many requests are in draft",
      "how many requests are in draft in capture code",
      "how many requests are in .*",
    ]
  ) {
    assertEquals(hits(turn), [], turn);
  }
});

Deno.test("each recipe counts only as the desk's requester, with nothing captured", () => {
  for (const r of NEW) {
    const recipe = r.recipe;
    assertEquals(recipe.id, r.id, r.file);
    assertEquals(recipe.extension, "@puddleworks/capture/requests");
    // Nothing in the turn reaches the method: no capture, the requester
    // from puddlerouter.yaml.
    assertEquals(recipe.inputs, {}, r.file);
    assertEquals(recipe.requester, "as", r.file);
    assertEquals(recipe.empty, "No requests are in that stage.", r.file);
    assertEquals(recipe.source, SOURCE, r.file);
    assertEquals(r.text.match(/^ {6}- name: /gm)?.length, 1, r.file);
  }
  for (const r of ONE) {
    assertEquals(r.recipe.dataName, `request-count-${r.stage}`);
    assertEquals(r.recipe.each, {
      path: "nonEmpty",
      line: "{name} in Capture: {requests}",
    });
    assertEquals(r.recipe.template, "{lines}");
    assertEquals(
      r.text.split("\n        task:\n")[1].trimEnd(),
      [
        "          type: model_method",
        "          modelIdOrName: capture",
        "          methodName: count_requests",
        "          inputs:",
        `            stage: ${r.stage}`,
        "            as: ${{ inputs.as }}",
      ].join("\n"),
      r.file,
    );
  }
  assertEquals(EACH.recipe.dataName, "request-count-all");
  assertEquals(EACH.recipe.each, {
    path: "stages",
    line: "{name}: {requests}",
  });
  assertEquals(EACH.recipe.template, "Requests in Capture by stage:\n{lines}");
  assertEquals(
    EACH.text.split("\n        task:\n")[1].trimEnd(),
    [
      "          type: model_method",
      "          modelIdOrName: capture",
      "          methodName: count_requests",
      "          inputs:",
      "            as: ${{ inputs.as }}",
    ].join("\n"),
  );
});

Deno.test("each answer holds stage names and numbers only", () => {
  // The lines show only `name` and `requests`; the template adds no field.
  for (const r of NEW) {
    const fields = [
      ...`${r.recipe.template}${r.recipe.each.line}`.matchAll(/\{([\w.]+)\}/g),
    ].map((m) => m[1]);
    for (const f of fields) {
      assert(["lines", "name", "requests"].includes(f), f);
    }
  }
});

Deno.test("the old recipes and the new ones never take each other's phrases (R8)", () => {
  for (const phrase of OLD_PHRASES) {
    assertEquals(
      NEW.filter((r) => matches(r, phrase)).map((r) => r.id),
      [],
      phrase,
    );
    assertEquals(OLD.filter((r) => matches(r, phrase)).length, 1, phrase);
  }
  const newPhrases = [
    ...EXAMPLES.map(([p]) => p),
    EACH_PHRASE,
    "how many are in draft?",
    "How many requests are in Draft in Capture?",
    "how many requests are withdrawn",
  ];
  for (const phrase of newPhrases) {
    assertEquals(
      OLD.filter((r) => matches(r, phrase)).map((r) => r.file),
      [],
      phrase,
    );
  }
  // Every workflow file ids is its own.
  const ids = [...NEW, ...OLD].map((r) => /^id: (.*)$/m.exec(r.text)?.[1]);
  assertEquals(new Set(ids).size, ids.length);
});

Deno.test("the README says how to ask, and the reads line to answer without asking", () => {
  const readme = read("README.md");
  const section = readme.slice(
    readme.indexOf("#### How many requests are in a stage"),
    readme.indexOf("### Capture asks Search about every new request"),
  );
  assert(section.length > 0);
  assert(
    section.includes('  - "@puddleworks/capture/requests count_requests"'),
  );
  // deno fmt rewraps prose, so a phrase may run over a line break.
  const prose = section.replace(/\s+/g, " ");
  for (
    const answer of [
      "No requests are in that stage.",
      "Requests in Capture by stage:",
    ]
  ) {
    assert(prose.includes(answer), answer);
  }
  for (const r of NEW) assert(prose.includes(`@puddleworks/${r.id}`), r.id);
});
