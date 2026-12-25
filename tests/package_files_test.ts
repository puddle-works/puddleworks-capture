// swamp refuses to package an extension whose manifest lists an extra file
// with an extension it does not allow, such as a shell script (Y300). Files
// without an extension, such as LICENSE, are allowed.
import { assert, assertEquals } from "@std/assert";
import { extname, join } from "@std/path";

const root = join(import.meta.dirname!, "..");
const manifest = Deno.readTextFileSync(join(root, "manifest.yaml"));
const ALLOWED = [".ts", ".json", ".md", ".yaml", ".yml", ".txt"];

// The additionalFiles entries of a manifest: every list item up to the next
// top-level key, skipping blank and comment lines, without quotes or a
// trailing comment.
function additionalFiles(text: string): string[] {
  const lines = text.split("\n");
  const start = lines.indexOf("additionalFiles:");
  if (start < 0) return [];
  const files: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line) && !line.startsWith("#")) break;
    const item = /^\s+-\s+(.*?)\s*(?:\s#.*)?$/.exec(line)?.[1];
    if (item) files.push(item.replace(/^(["'])(.*)\1$/, "$2"));
  }
  return files;
}

const refused = (text: string) =>
  additionalFiles(text).filter((file) =>
    extname(file) !== "" && !ALLOWED.includes(extname(file))
  );

Deno.test("the manifest lists only extra files swamp will package", () => {
  const files = additionalFiles(manifest);
  assert(files.includes("README.md"), files.join(", "));
  assert(files.includes("LICENSE"), files.join(", "));
  assertEquals(refused(manifest), []);
});

Deno.test("a refused file is found wherever it sits in the list", async (t) => {
  // The next top-level key ends the list, so its x.sh is not an extra file.
  const list = (middle: string) =>
    `additionalFiles:\n  - README.md\n${middle}  - LICENSE\nlabels:\n  - x.sh\n`;
  const cases = [
    ["after a comment line", "  # the sender\n  - a.sh\n", ["a.sh"]],
    ["after a blank line", "\n  - b.sh\n", ["b.sh"]],
    ["quoted, with a comment", '  - "c.sh" # sender\n', ["c.sh"]],
    ["nowhere", "", []],
  ] as const;
  for (const [name, middle, expected] of cases) {
    await t.step(
      name,
      () => assertEquals(refused(list(middle)), [...expected]),
    );
  }
});
