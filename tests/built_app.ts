// What swamp app build wrote for the Capture app, read for tests/app_test.ts.
// Kept apart from it so CI's built-app step can run app_test.ts with
// --allow-read only; tests/built_app_test.ts, which needs to write temporary
// folders, runs in the extension job.
import { join } from "@std/path";

/** Whether `dir` has a dist/ at all; any error but its absence throws. */
export function hasDist(dir: string): boolean {
  try {
    Deno.statSync(join(dir, "dist"));
    return true;
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) return false;
    throw e;
  }
}

/**
 * The built app's scripts, or undefined when `dir` has no dist/ at all.
 * Once dist/ is there, a missing or unreadable dist/assets throws, so a broken
 * build fails the check instead of skipping it (T2).
 */
export function builtScripts(dir: string): string[] | undefined {
  if (!hasDist(dir)) return undefined;
  const assets = join(dir, "dist/assets");
  return [...Deno.readDirSync(assets)].filter((e) => e.name.endsWith(".js"))
    .map((e) => join(assets, e.name));
}
