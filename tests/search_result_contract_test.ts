// Capture reads search-result/v1 as Search writes it, so it tests against
// Search's own example. It lives here, not beside the reader, because the
// extension never names the other apps (independence_test.ts). CI checks
// Search out into search/; a checkout beside this one works too. With
// neither, the test is skipped.
import { assertEquals } from "@std/assert";
import { parseSearchResult } from "../extensions/models/_lib/capture/search_client.ts";

function searchExample(): URL | undefined {
  for (const dir of ["../search/", "../../search/"]) {
    const file = new URL(
      `${dir}docs/contracts/search-result-v1.example.json`,
      import.meta.url,
    );
    try {
      Deno.statSync(file);
      return file;
    } catch {
      // Not checked out there.
    }
  }
}

const example = searchExample();
Deno.test({
  name: "reads Search's search-result/v1 example",
  ignore: example === undefined,
  fn: async () => {
    const parsed = parseSearchResult(
      JSON.parse(await Deno.readTextFile(example!)),
    );
    assertEquals(parsed.format, "puddleworks.dev/search-result/v1");
    assertEquals(parsed.found.length > 0, true);
    assertEquals(
      parsed.found.every((f) => Array.isArray(f.barriers)),
      true,
    );
  },
});
