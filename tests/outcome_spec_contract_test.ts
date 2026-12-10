// The Factory reads Capture's outcome-spec/v1 and refuses one whose specHash
// isn't its specification's, so Capture reads the Factory's own example with
// its schema and works the hash out as Capture does. It lives here, not beside
// the schema, because the extension never names the other apps
// (independence_test.ts). CI checks the Factory out into factory/; a checkout
// beside this one works too. With neither, the test is skipped.
import { assertEquals } from "@std/assert";
import {
  OutcomeSpecV1Schema,
  specHashInput,
  SpecificationContentSchema,
} from "../extensions/models/_lib/domain/index.ts";
import { sha256 } from "../extensions/models/_lib/capture/services.ts";

function factoryExample(name: string): URL | undefined {
  for (const dir of ["../factory/", "../../puddleworks-factory/"]) {
    const file = new URL(`${dir}docs/contracts/${name}`, import.meta.url);
    try {
      Deno.statSync(file);
      return file;
    } catch {
      // Not checked out there.
    }
  }
}

const example = factoryExample("outcome-spec.v1.example.json");

Deno.test({
  name: "reads the Factory's outcome-spec.v1 example, hash and all",
  ignore: example === undefined,
  fn: async () => {
    const parsed = OutcomeSpecV1Schema.safeParse(
      JSON.parse(await Deno.readTextFile(example!)),
    );
    assertEquals(parsed.error?.issues ?? [], []);
    const doc = parsed.data!;
    // Only the content is hashed: not its version or change summary.
    const content = SpecificationContentSchema.parse(doc.specification);
    assertEquals(
      doc.agreement.specHash,
      await sha256(specHashInput(content)),
    );
  },
});
