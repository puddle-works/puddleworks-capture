// swamp refuses to package an extension whose manifest lists an extra file
// with an extension it does not allow, such as a shell script (Y300). Files
// without an extension, such as LICENSE, are allowed.
import { assert, assertEquals } from "@std/assert";
import { extname, join } from "@std/path";

const root = join(import.meta.dirname!, "..");
const manifest = Deno.readTextFileSync(join(root, "manifest.yaml"));
const additionalFiles =
  (/^additionalFiles:\n((?: {2}- .*\n)+)/m.exec(manifest)?.[1] ?? "")
    .split("\n").filter(Boolean).map((line) => line.slice(4));
const ALLOWED = [".ts", ".json", ".md", ".yaml", ".yml", ".txt"];

Deno.test("the manifest lists only extra files swamp will package", () => {
  assert(additionalFiles.includes("README.md"), additionalFiles.join(", "));
  const refused = additionalFiles.filter((file) =>
    extname(file) !== "" && !ALLOWED.includes(extname(file))
  );
  assertEquals(refused, []);
});
