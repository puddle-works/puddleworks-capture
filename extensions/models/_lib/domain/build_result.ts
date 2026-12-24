import { z } from "npm:zod@4.6.7";

/**
 * puddleworks.dev/build-result/v1 and /v2: what a build produced, and where
 * it is. The Factory owns the contract; this is Capture's reader of it, with
 * the Factory's rules for each field. Fields Capture doesn't know are
 * dropped, as the contract lets a reader do.
 *
 * v2 carries what the build published as puddlerouter recipes: `recipe` when
 * it published one, `recipes` (2 to 20, ids unique) when it published several,
 * never both. Capture checks every agreed phrase is in some recipe's phrases,
 * and each recipe's answer when there is nothing to show. A reader older than
 * `recipes` drops it and finds no recipe. v2 has no puddlerouter evidence:
 * the outcome owner sends the phrases through puddlerouter and records that
 * in Capture (record_router_test). v1 is still read, with each example's
 * `recipeId` and `router` as the builder reported them; it can't release a
 * request, as it carries no recipe.
 */
export const BUILD_RESULT_V1 = "puddleworks.dev/build-result/v1";
export const BUILD_RESULT_V2 = "puddleworks.dev/build-result/v2";

/** How puddlerouter answered a phrase: straight away, or after a yes. */
export const ROUTER_OUTCOMES = ["answered", "answered-after-yes"] as const;

// The page links to these, so only https is taken.
const httpsUrl = z.url({ protocol: /^https$/ });

const repoPath = z.string().min(1).refine(
  (p) => !p.startsWith("/") && !p.split("/").includes(".."),
  "must be relative to the repository root and stay inside it",
);

/**
 * A registry package name: a scope, then one or more parts, such as
 * `@puddleworks/capture` or `@swamp/aws/ec2`. No part is empty.
 */
const packageName = z.string().regex(/^@[a-z0-9-]+(\/[a-z0-9-]+)+$/);

const example = z.object({
  phrase: z.string().trim().min(1).max(500),
  passed: z.boolean(),
  detail: z.string().max(2_000).optional(),
});

const common = {
  kind: z.literal("BuildResult"),
  name: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  extension: packageName,
  entryPointRef: packageName,
  repository: httpsUrl,
  path: repoPath.optional(),
  buildRef: z.string().min(1).max(500),
  pullRequest: httpsUrl.optional(),
  /** The outcome spec's request url, version and hash, copied as they were. */
  source: z.object({
    url: z.url({ protocol: /^https?$/ }),
    version: z.number().int().positive().optional(),
    specHash: z.string().min(1).optional(),
  }).optional(),
  published: z.object({
    // Trimmed, as record_acceptance_test trims the label it tests (#145).
    version: z.string().trim().min(1).max(100),
    visibility: z.enum(["public", "private"]),
  }).optional(),
  builtAt: z.iso.datetime(),
};

export const BuildResultV1Schema = z.object({
  apiVersion: z.literal(BUILD_RESULT_V1),
  ...common,
  /** How the built recipe answered each example phrase it was run with. */
  examples: z.array(example.extend({
    /** The id of the puddlerouter recipe that answered the phrase. */
    recipeId: z.string().min(1).max(200).optional(),
    /** The phrase sent through puddlerouter in the desk, and what came back. */
    router: z.object({
      testedAt: z.iso.datetime(),
      /** The extension's version installed when the phrase went through. */
      version: z.string().min(1).max(100),
      /** answered-after-yes: a write recipe asked for a yes, then ran. */
      outcome: z.enum(ROUTER_OUTCOMES),
      /** The request the recipe says it answers, as the router's match gave it. */
      source: z.object({
        url: z.url({ protocol: /^https?$/ }),
        version: z.number().int().positive().optional(),
      }).optional(),
    }).optional(),
  })).max(50).optional(),
});
export type BuildResultV1 = z.infer<typeof BuildResultV1Schema>;

/** A puddlerouter recipe as published, copied from its tag. */
const publishedRecipe = z.object({
  id: z.string().min(1).max(200),
  /**
   * The agreed phrases it answers, compared with them as written, which are
   * trimmed too.
   */
  phrases: z.array(z.string().trim().min(1).max(500)).min(1).max(50),
  /** What it answers when there is nothing to show. */
  empty: z.string().trim().min(1).max(2_000),
});
export type PublishedRecipe = z.infer<typeof publishedRecipe>;

export const BuildResultV2Schema = z.object({
  apiVersion: z.literal(BUILD_RESULT_V2),
  ...common,
  /** How the builder's own check of each example phrase came out. */
  examples: z.array(example).max(50).optional(),
  /**
   * The one recipe the build published. Absent before anything is published,
   * and when it published several.
   */
  recipe: publishedRecipe.optional(),
  /** The recipes, when the build published several. */
  recipes: z.array(publishedRecipe).min(2).max(20).optional(),
}).superRefine((result, ctx) => {
  if (result.recipe && result.recipes) {
    ctx.addIssue({
      code: "custom",
      path: ["recipes"],
      message:
        "give recipe for one published recipe or recipes for several, not both.",
    });
  }
  // Each repeated id is named once, however often it repeats.
  const ids = (result.recipes ?? []).map((r) => r.id);
  const repeated = new Set(ids.filter((id, i) => ids.indexOf(id) !== i));
  for (const id of repeated) {
    ctx.addIssue({
      code: "custom",
      path: ["recipes"],
      message: `the recipe id "${id}" is listed more than once.`,
    });
  }
});
export type BuildResultV2 = z.infer<typeof BuildResultV2Schema>;

export type BuildResult = BuildResultV1 | BuildResultV2;

/** What a delivery recorded by hand says it is, where a build result says its apiVersion. */
export const DELIVERY = "capture/delivery";

/**
 * A version a builder delivered and recorded by hand, with no factory and no
 * build result (#132). Capture keeps it with build results, so it stands for
 * the agreed version as a published build does, and the outcome owner's
 * acceptance test of `published.version` releases it. It is Capture's own
 * record, never read from a file: no factory writes one.
 */
export interface Delivery {
  apiVersion: typeof DELIVERY;
  source: { version: number; specHash: string };
  published: { version: string };
  /** Where to see it, such as a pull request or a deployed page. */
  link?: string;
  note?: string;
  /** When it was recorded. */
  builtAt: string;
}

/**
 * The recipes a build result says were published: its `recipes`, or its one
 * `recipe`. None for v1, which doesn't carry them.
 */
export function publishedRecipes(result: BuildResult): PublishedRecipe[] {
  if (result.apiVersion === BUILD_RESULT_V1) return [];
  return result.recipes ?? (result.recipe ? [result.recipe] : []);
}

const BuildResultSchema = z.discriminatedUnion("apiVersion", [
  BuildResultV1Schema,
  BuildResultV2Schema,
]);

/** Reads a build result from parsed JSON. Problems are in plain words. */
export function parseBuildResult(
  value: unknown,
): { ok: true; result: BuildResult } | { ok: false; problems: string[] } {
  const parsed = BuildResultSchema.safeParse(value);
  if (parsed.success) return { ok: true, result: parsed.data };
  return {
    ok: false,
    problems: parsed.error.issues.map((issue) => {
      const where = issue.path.join(".") || "(top level)";
      return where === "apiVersion" || where === "(top level)" &&
          issue.code === "invalid_union"
        ? `apiVersion must be "${BUILD_RESULT_V1}" or "${BUILD_RESULT_V2}".`
        : `${where}: ${issue.message}`;
    }),
  };
}

/**
 * The request a build result's `source.url` names: the id in the last
 * `/requests/<id>` of its path, whatever comes before it. That page's
 * address can change, or be written another way, after the outcome spec is
 * agreed; the result's version and spec hash show what it was built from.
 */
export function requestIdOf(url: string): string | null {
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    return null;
  }
  const id = /\/requests\/([^/]+)\/?$/.exec(path)?.[1];
  if (!id) return null;
  try {
    return decodeURIComponent(id);
  } catch {
    return null;
  }
}
