// How tests/app_test.ts decides whether the app is built (T2): in temporary
// folders, so it needs --allow-write, which CI's built-app step doesn't give.
import { assertEquals, assertThrows } from "@std/assert";
import { join } from "@std/path";
import { builtScripts } from "./built_app.ts";

Deno.test("a missing dist/ skips the built-app check, and a broken one fails it (T2)", () => {
  const dir = Deno.makeTempDirSync();
  try {
    assertEquals(builtScripts(dir), undefined);
    // Any other error looking for dist/ fails the check too (T3): here dist/
    // would sit under a plain file.
    Deno.writeTextFileSync(join(dir, "plain"), "");
    assertThrows(
      () => builtScripts(join(dir, "plain")),
      Deno.errors.NotADirectory,
    );
    Deno.mkdirSync(join(dir, "dist"));
    Deno.writeTextFileSync(join(dir, "dist/index.html"), "");
    assertThrows(() => builtScripts(dir), Deno.errors.NotFound);
    Deno.writeTextFileSync(join(dir, "dist/assets"), "");
    assertThrows(() => builtScripts(dir));
    Deno.removeSync(join(dir, "dist/assets"));
    Deno.mkdirSync(join(dir, "dist/assets"));
    Deno.writeTextFileSync(join(dir, "dist/assets/a.js"), "");
    Deno.writeTextFileSync(join(dir, "dist/assets/a.css"), "");
    assertEquals(builtScripts(dir), [join(dir, "dist/assets/a.js")]);
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
});
