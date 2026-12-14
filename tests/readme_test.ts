// The README's spec examples are what people copy (#140), so each one that
// is complete must be a spec edit_specification takes, effects and all.
import { assert, assertEquals } from "@std/assert";
import { dirname, join } from "@std/path";
import {
  SpecificationContentSchema,
  specificationProblems,
} from "../extensions/models/_lib/domain/index.ts";

const readme = Deno.readTextFileSync(
  join(dirname(new URL(import.meta.url).pathname), "../README.md"),
);

/** Each `--input 'specification={…}'` with JSON that isn't cut short. */
function specExamples(text: string) {
  return [...text.matchAll(/--input 'specification=(\{.*?\})'/g)]
    .map(([, json]) => json)
    .filter((json) => !json.includes("…"))
    .map((json) => JSON.parse(json));
}

Deno.test("the README's spec examples are specs edit_specification takes, with effects", () => {
  const examples = specExamples(readme);
  assert(examples.length > 0);
  for (const example of examples) {
    const parsed = SpecificationContentSchema.safeParse(example);
    assert(parsed.success, JSON.stringify(parsed.error?.issues));
    assert(example.effects, JSON.stringify(example));
    assertEquals(Object.keys(example.effects).sort(), ["changes", "kind"]);
  }
});

Deno.test("the README shows a low-risk, small spec that can be proposed", () => {
  const section = readme.slice(
    readme.indexOf("### Define in proportion"),
    readme.indexOf("## Add-ons in detail"),
  );
  const light = specExamples(section).filter((s) =>
    s.risk === "low" && s.complexity === "small"
  );
  assertEquals(light.length, 1);
  assertEquals(
    specificationProblems(SpecificationContentSchema.parse(light[0])),
    [],
  );
});
