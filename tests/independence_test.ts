// Capture stands alone (ADR-002, ADR-003): the extension is the whole product,
// and it never reaches into the other Puddleworks apps.
import { assertEquals, assertGreater } from "@std/assert";
import { join, relative } from "@std/path";

const root = join(import.meta.dirname!, "..");

function files(dir: string): string[] {
  const found: string[] = [];
  for (const entry of Deno.readDirSync(dir)) {
    // Builds, and the app's packages and the copy of swamp's platform that
    // swamp app init, dev and build write; none of them is Capture's code.
    if (["dist", "node_modules", ".swamp-platform"].includes(entry.name)) {
      continue;
    }
    const path = join(dir, entry.name);
    if (entry.isDirectory) found.push(...files(path));
    else found.push(path);
  }
  return found;
}

const at = (path: string) => relative(root, path);
const code = ["extensions", "web", "workflows"].flatMap((d) =>
  files(join(root, d))
);

Deno.test("scans something", () => {
  assertGreater(code.length, 0);
});

Deno.test("never mentions the other Puddleworks apps or their vaults", () => {
  const forbidden = [
    // The owner's old personal scope, from before the packages moved to
    // @puddleworks/ (ADR-001). Built from parts so the handle isn't written
    // out here.
    new RegExp(["@", "mes" + "gme", "/"].join("")),
    /vault\.get/,
    /puddleworks-(factory|distribution)/i,
  ];
  const hits = code.flatMap((path) => {
    const text = Deno.readTextFileSync(path);
    return forbidden.filter((re) => re.test(text)).map((re) =>
      `${at(path)}: ${re}`
    );
  });
  assertEquals(hits, []);
});

// A request is a request. "Puddleworks" and the header's "puddle works"
// wordmark are the brand, so only the bare word is caught.
Deno.test("never calls a request a puddle", () => {
  // assets.ts is the page minified, built from web/src, which is scanned.
  const source = code.filter((path) => !path.endsWith("_lib/web/assets.ts"));
  // The page writes the wordmark with h(): "puddle ", then the accent span.
  const wordmark = (line: string, next = "") =>
    line.trim() === '"puddle ",' && next.includes('"brand-accent" }, "works"');
  const hits = source.flatMap((path) => {
    const lines = Deno.readTextFileSync(path).split("\n");
    return lines
      .map((line, i) => ({ line, i, where: `${at(path)}:${i + 1}` }))
      .filter(({ line, i }) =>
        /\bpuddles?\b(?! <span class(Name)?="brand-accent">works<\/span>)/i
          .test(line) && !wordmark(line, lines[i + 1])
      )
      .map(({ where }) => where);
  });
  assertEquals(hits, []);
});

Deno.test("keeps the domain free of I/O, so a phone app can use it", () => {
  const domain = files(join(root, "extensions/models/_lib/domain")).filter(
    (path) => path.endsWith(".ts") && !/_test\.ts$|test_\w+\.ts$/.test(path),
  );
  assertGreater(domain.length, 0);
  const imports = domain.flatMap((path) =>
    [...Deno.readTextFileSync(path).matchAll(/from "([^"]+)"/g)]
      .map((m) => m[1]!)
      .filter((spec) => !spec.startsWith("./") && !spec.startsWith("npm:zod@"))
      .map((spec) => `${at(path)}: ${spec}`)
  );
  assertEquals(imports, []);
});
