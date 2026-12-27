import {
  BUILD_RESULT_V1,
  type BuildResult,
  DELIVERY,
  type Delivery,
  publishedRecipes,
} from "./build_result.ts";
import { canonicalJson } from "./canonical.ts";
import { DomainError } from "./errors.ts";
import { applyTransition, statusWords } from "./lifecycle.ts";
import {
  type AcceptanceTest,
  type AcceptanceTestOutcome,
  type BuildResultRecord,
  type ExampleCheck,
  type Person,
  type Request,
  type RouterTest,
  type RouterTestOutcome,
  specKind,
} from "./model.ts";
import { canStartBuilding, requirePermission } from "./permissions.ts";
import { BUILT_FROM_AGREED, latestAgreed } from "./specification.ts";

/** The extension's page on the swamp registry. */
export function registryUrl(extension: string): string {
  return `https://swamp-club.com/extensions/${extension}`;
}

/**
 * The build that stands for the agreed version: the one built last, or
 * recorded last when two were built at once. None once a new version is
 * agreed, until something is built from it.
 */
export function currentBuild(request: Request): BuildResultRecord | undefined {
  const agreed = latestAgreed(request);
  if (!agreed) return undefined;
  let current: BuildResultRecord | undefined;
  for (const record of request.buildResults) {
    if (record.specVersion !== agreed.version) continue;
    if (!current || record.result.builtAt >= current.result.builtAt) {
      current = record;
    }
  }
  return current;
}

/** The agreed spec a result was built from. */
export function builtFrom(request: Request, result: BuildResult | Delivery) {
  return request.specifications.find((s) =>
    s.version === result.source?.version
  ) ?? latestAgreed(request);
}

/**
 * The outcome owner's latest router test of a version: the one that counts,
 * as each new test replaces the last.
 */
export function routerTestFor(
  request: Request,
  version: string | undefined,
): RouterTest | undefined {
  if (version === undefined) return undefined;
  return (request.routerTests ?? []).findLast((t) => t.version === version);
}

/**
 * Each example in the recipe the result was built from, against what the
 * result reported for it and what the outcome owner's router test of its
 * published version said. Phrases the spec doesn't have are left out.
 */
export function exampleChecks(
  request: Request,
  result: BuildResult | Delivery,
): ExampleCheck[] {
  // A delivery recorded by hand reports no examples.
  const examples = result.apiVersion === DELIVERY ? undefined : result.examples;
  const test = routerTestFor(request, result.published?.version);
  return (builtFrom(request, result)?.content.recipe?.examples ?? []).map(
    ({ phrase }) => {
      const reported = examples?.find((e) => e.phrase === phrase);
      const tested = test?.results.find((t) => t.phrase === phrase);
      const v1 = result.apiVersion === BUILD_RESULT_V1
        ? result.examples?.find((e) => e.phrase === phrase)
        : undefined;
      return {
        phrase,
        requested: phrase === request.requestedPhrase,
        outcome: !reported ? "missing" : reported.passed ? "passed" : "failed",
        detail: reported?.detail ?? null,
        routerTest: tested
          ? {
            outcome: tested.outcome,
            note: tested.note,
            recordedAt: test!.recordedAt,
          }
          : null,
        recipeId: v1?.recipeId ?? null,
        router: v1?.router ?? null,
      };
    },
  );
}

/** What the outcome owner's router test says against one example, in plain words. */
function routerProblem(
  { phrase, routerTest }: ExampleCheck,
  version: string,
): string[] {
  if (!routerTest) {
    return [
      `The example "${phrase}" hasn't been sent through puddlerouter with version ${version}.`,
    ];
  }
  if (routerTest.outcome === "not-answered") {
    return [
      `The example "${phrase}" wasn't answered through puddlerouter${
        routerTest.note ? `: ${routerTest.note}` : "."
      }`,
    ];
  }
  return [];
}

/**
 * What stops this build being the release, in plain words. Empty means
 * released. The builder's checks must pass; the published recipe must have
 * every agreed phrase as written and the agreed answer when there is nothing
 * to show; and the outcome owner must have sent every phrase through
 * puddlerouter with the published version and had it answered.
 */
export function releaseProblems(
  request: Request,
  record: BuildResultRecord,
): string[] {
  const { result } = record;
  const spec = builtFrom(request, result)?.content;
  if (spec && specKind(spec) === "app") {
    return appReleaseProblems(request, record);
  }
  // recordDelivery refuses a recipe spec, which only a build result releases.
  if (result.apiVersion === DELIVERY) {
    return [
      "A recipe spec is released on a build result with its published recipe, not a delivery recorded by hand.",
    ];
  }
  const checks = exampleChecks(request, result);
  const problems: string[] = checks.length === 0
    ? [
      "The agreed spec has no recipe examples to check it against. Revise it to add a recipe.",
    ]
    : checks.flatMap(({ phrase, requested, outcome, detail }) => {
      if (outcome === "failed") {
        return [
          `The example "${phrase}" failed${detail ? `: ${detail}` : "."}`,
        ];
      }
      if (outcome === "missing") {
        return [
          requested
            ? `The requested phrase "${phrase}" wasn't reported.`
            : `The example "${phrase}" wasn't reported.`,
        ];
      }
      return [];
    });
  const whenEmpty = builtFrom(request, result)?.content.recipe?.whenEmpty
    .trim() ?? "";
  if (checks.length > 0 && !whenEmpty) {
    problems.push(
      "Say what the answer is when there is nothing to show. Revise the spec to add it.",
    );
  }
  if (!result.published) {
    problems.push("It isn't published yet.");
    return problems;
  }
  // Each agreed phrase must be in some published recipe, and each recipe
  // must answer the agreed whenEmpty. With one recipe there is no need to
  // name it.
  const recipes = publishedRecipes(result);
  const several = recipes.length > 1;
  if (recipes.length === 0) {
    problems.push(
      result.apiVersion === BUILD_RESULT_V1
        ? "It is a build-result/v1, which doesn't carry the published recipe. Record a build-result/v2."
        : "The build result doesn't carry the published recipe.",
    );
  } else {
    for (const { phrase } of checks) {
      if (!recipes.some((r) => r.phrases.includes(phrase))) {
        problems.push(
          several
            ? `No published recipe has the example "${phrase}" as written.`
            : `The published recipe doesn't have the example "${phrase}" as written.`,
        );
      }
    }
    for (const { id, empty } of recipes) {
      if (whenEmpty && empty !== whenEmpty) {
        problems.push(
          `The published recipe ${
            several ? `"${id}" ` : ""
          }answers "${empty}" when there is nothing to show, not the agreed "${whenEmpty}".`,
        );
      }
    }
  }
  problems.push(
    ...checks.flatMap((c) => routerProblem(c, result.published!.version)),
  );
  return problems;
}

/**
 * The outcome owner's latest acceptance test of a version: the one that
 * counts, as each new test replaces the last.
 */
export function acceptanceTestFor(
  request: Request,
  version: string | undefined,
): AcceptanceTest | undefined {
  if (version === undefined) return undefined;
  return (request.acceptanceTests ?? []).findLast((t) => t.version === version);
}

/**
 * What stops an app spec's build being the release, in plain words: it must
 * be published, and the outcome owner's latest acceptance test of the
 * published version must pass every agreed acceptance criterion. No recipe or
 * router test is needed, as an app isn't answered through a router.
 */
function appReleaseProblems(
  request: Request,
  { result }: BuildResultRecord,
): string[] {
  const criteria = builtFrom(request, result)?.content.acceptanceCriteria ??
    [];
  if (!result.published) return ["It isn't published yet."];
  const version = result.published.version;
  const test = acceptanceTestFor(request, version);
  if (!test) {
    return [
      `The outcome owner hasn't recorded an acceptance test of version ${version}.`,
    ];
  }
  return criteria.flatMap(({ id }) => {
    const tried = test.results.find((r) => r.criterionId === id);
    if (!tried) {
      return [
        `Acceptance criterion ${id} wasn't tried with version ${version}.`,
      ];
    }
    if (tried.outcome === "failed") {
      return [
        `Acceptance criterion ${id} failed${
          tried.note ? `: ${tried.note}` : "."
        }`,
      ];
    }
    return [];
  });
}

/** Released when the current build has nothing stopping it; building otherwise. */
function settle(before: Request, after: Request, actor: Person, at: string) {
  const current = currentBuild(after);
  const released = !!current && releaseProblems(after, current).length === 0;
  const to = released ? "released" : "building";
  if (to === before.status) return { ...after, updatedAt: at };
  return applyTransition(after, actor, released ? "release" : "build", at);
}

/**
 * Whether the agreed spec has something to release it on: recipe examples
 * for a recipe spec, acceptance criteria for an app spec. A recipe spec
 * agreed before recipes (or with none) can't be released and isn't built
 * until a revision adds one.
 */
export function hasAgreedReleaseCheck(request: Request): boolean {
  const content = latestAgreed(request)?.content;
  if (!content) return false;
  return specKind(content) === "app"
    ? content.acceptanceCriteria.length > 0
    : (content.recipe?.examples.length ?? 0) > 0;
}

/**
 * Starts building an agreed request, before any build result: it moves to
 * building, so the person who asked can see work has begun. Results recorded
 * after that keep it there until one is released. A released request isn't
 * started again; a newer unreleased result takes it back to building. An
 * agreed spec with nothing to release it on is refused: revise it first.
 */
export function startBuilding(
  request: Request,
  actor: Person,
  at: string,
): Request {
  const role = requirePermission(request, actor, "startBuilding");
  if (!canStartBuilding(role, actor)) {
    throw new DomainError(
      "not_allowed",
      "As the outcome owner you can't start building unless you are a builder in the people list.",
    );
  }
  if (request.status !== "agreed") {
    throw new DomainError(
      "invalid_state",
      `Can't start building a request that is ${
        statusWords(request.status)
      }; it must be agreed.`,
    );
  }
  if (!hasAgreedReleaseCheck(request)) {
    throw new DomainError(
      "invalid_state",
      specKind(latestAgreed(request)!.content) === "app"
        ? "The agreed app spec has no acceptance criteria, so nothing built from it can be released. Revise it to add some, then start building once that is agreed."
        : "The agreed spec has no recipe examples, so nothing built from it can be released. Revise it to add a recipe, then start building once that is agreed.",
    );
  }
  return applyTransition(request, actor, "build", at);
}

/**
 * Records what a build of the agreed version produced. The first moves the
 * request to building, unless it already was; it is released once the
 * current build is published and every example in the agreed recipe passed. A
 * newer build that isn't takes it back to building. The same result twice
 * changes nothing.
 */
export function recordBuildResult(
  request: Request,
  actor: Person,
  result: BuildResult,
  at: string,
): Request {
  requirePermission(request, actor, "recordBuildResult");
  if (!BUILT_FROM_AGREED.includes(request.status)) {
    throw new DomainError(
      "invalid_state",
      `Can't record a build result for a request that is ${
        statusWords(request.status)
      }; it must be agreed, building or released.`,
    );
  }
  const agreed = latestAgreed(request)!;
  const { version, specHash } = result.source ?? {};
  if (version === undefined || specHash === undefined) {
    throw new DomainError(
      "invalid_input",
      "The build result doesn't say which version and spec hash it was built from, so Capture can't check it was built from what was agreed.",
    );
  }
  if (version !== agreed.version) {
    throw new DomainError(
      "invalid_state",
      `The build result is for version ${version}, but version ${agreed.version} is agreed.`,
    );
  }
  const agreement = request.agreements.findLast((a) =>
    a.specVersion === agreed.version
  );
  if (specHash !== agreement?.specHash) {
    throw new DomainError(
      "invalid_state",
      `The build result's spec hash isn't the one agreed for version ${agreed.version}, so it was built from something else.`,
    );
  }
  const same = canonicalJson(result);
  if (
    request.buildResults.some((r) =>
      r.specVersion === version && canonicalJson(r.result) === same
    )
  ) {
    return request;
  }
  // A build recorded without its report of each phrase may gain one later,
  // under its own label: it is the same build, so a test of that label
  // still tested it (#166).
  const addsExamples = addsExamplesTo(request, version, result);
  // A spec is released on a test of a version label: the owner's acceptance
  // test for an app, as for a delivery, or the router test for a recipe. So
  // a build can't reuse a label used or tested for something else (#145).
  if (result.published && !addsExamples) {
    const mine = withoutBuiltAt(result);
    refuseUsedLabel(
      request,
      result.published.version,
      (r) => withoutBuiltAt(r) === mine,
      "build",
    );
  }
  const recorded: Request = {
    ...request,
    buildResults: [...request.buildResults, {
      specVersion: version,
      recordedBy: actor.userId,
      recordedAt: at,
      result,
      ...(addsExamples && { addsExamples: true as const }),
    }],
  };
  return settle(request, recorded, actor, at);
}

/**
 * Whether `result` is the last build recorded under its label with examples
 * added and nothing else changed, `builtAt` included: each example already
 * reported is kept as it was, and each new one is a phrase not reported
 * before, given once (#166).
 */
function addsExamplesTo(
  request: Request,
  version: number,
  result: BuildResult,
): boolean {
  const label = result.published?.version;
  if (label === undefined) return false;
  const last = request.buildResults.findLast((b) =>
    b.specVersion === version && b.result.published?.version === label
  )?.result;
  if (!last || last.apiVersion === DELIVERY) return false;
  const { examples: before = [], ...rest } = last;
  const { examples: after = [], ...mine } = result;
  if (canonicalJson(rest) !== canonicalJson(mine)) return false;
  const had = new Set(before.map((e) => e.phrase));
  const kept = after.filter((e) => had.has(e.phrase));
  const added = after.filter((e) => !had.has(e.phrase)).map((e) => e.phrase);
  const sorted = (list: unknown[]) => list.map(canonicalJson).sort().join();
  return added.length > 0 && new Set(added).size === added.length &&
    sorted(kept) === sorted(before);
}

/**
 * An acceptance test counts for a version label, so a label used before
 * can't stand for anything else, such as a swapped delivery or build, or a
 * later revision's: the owner's test of it would release that untested
 * (#138). Only the same delivery or build may be recorded under it again;
 * `sameAs` says which recorded results are that.
 */
function refuseUsedLabel(
  request: Request,
  version: string,
  sameAs: (r: BuildResult | Delivery) => boolean,
  what: "delivery" | "build",
): void {
  const isThis = (b: BuildResultRecord) =>
    b.result.published?.version === version && sameAs(b.result);
  const used =
    request.buildResults.some((b) =>
      b.result.published?.version === version && !sameAs(b.result)
    ) ||
    (request.acceptanceTests ?? []).some((t) =>
      t.version === version && !request.buildResults.some(isThis)
    ) ||
    (request.routerTests ?? []).some((t) =>
      t.version === version && !request.buildResults.some(isThis)
    );
  if (used) {
    throw new DomainError(
      "invalid_input",
      `Version "${version}" was already used on this request for something else, and a test of it may count for it. Give this ${what} a label of its own, such as the date or a new number.`,
    );
  }
}

/** A result with its build time left out, to compare two of them. */
function withoutBuiltAt(r: BuildResult | Delivery): string {
  const { builtAt: _, ...rest } = r;
  return canonicalJson(rest);
}

/**
 * Records a version of an agreed general (app) spec that a builder delivered
 * by hand, for a Capture with no factory (#132): a version label, with an
 * optional link and note. It stands for the agreed version as a published
 * build does, so the request moves to building, and the outcome owner's
 * acceptance test of that version releases it. A newer delivery takes a
 * released request back to building; the same one twice changes nothing. A
 * recipe spec is refused: only a build result carries its published recipe.
 */
export function recordDelivery(
  request: Request,
  actor: Person,
  delivery: { version: string; link?: string; note?: string },
  at: string,
): Request {
  const role = requirePermission(request, actor, "startBuilding");
  if (!canStartBuilding(role, actor)) {
    throw new DomainError(
      "not_allowed",
      "As the outcome owner you can't record a delivery unless you are a builder in the people list.",
    );
  }
  if (!BUILT_FROM_AGREED.includes(request.status)) {
    throw new DomainError(
      "invalid_state",
      `Can't record a delivery for a request that is ${
        statusWords(request.status)
      }; it must be agreed, building or released.`,
    );
  }
  const agreed = latestAgreed(request)!;
  if (specKind(agreed.content) !== "app") {
    throw new DomainError(
      "invalid_state",
      "This is a recipe spec, released only on a build result that carries its published recipe: record one with record_build_result.",
    );
  }
  const version = delivery.version.trim();
  if (!version) {
    throw new DomainError("invalid_input", "Say which version was delivered.");
  }
  const link = delivery.link?.trim();
  const note = delivery.note?.trim();
  const agreement = request.agreements.findLast((a) =>
    a.specVersion === agreed.version
  )!;
  const result: Delivery = {
    apiVersion: DELIVERY,
    source: { version: agreed.version, specHash: agreement.specHash },
    published: { version },
    ...(link && { link }),
    ...(note && { note }),
    builtAt: at,
  };
  // A retry of the same delivery changes nothing, as with build results.
  const same = withoutBuiltAt(result);
  const sameAs = (r: BuildResult | Delivery) =>
    r.apiVersion === DELIVERY && withoutBuiltAt(r) === same;
  const current = currentBuild(request)?.result;
  if (current && sameAs(current)) return request;
  refuseUsedLabel(request, version, sameAs, "delivery");
  const recorded: Request = {
    ...request,
    buildResults: [...request.buildResults, {
      specVersion: agreed.version,
      recordedBy: actor.userId,
      recordedAt: at,
      result,
    }],
  };
  return settle(request, recorded, actor, at);
}

/**
 * Records the outcome owner sending the agreed phrases through puddlerouter
 * on their own desk, with the current build's published version installed.
 * It replaces their last test of that version, and releases the request
 * once nothing else stops it; a test that no longer passes takes a released
 * request back to building.
 */
export function recordRouterTest(
  request: Request,
  actor: Person,
  test: {
    version: string;
    results: { phrase: string; outcome: RouterTestOutcome; note?: string }[];
  },
  at: string,
): Request {
  requirePermission(request, actor, "recordRouterTest");
  const current = currentBuild(request);
  if (
    (request.status !== "building" && request.status !== "released") ||
    !current?.result.published
  ) {
    throw new DomainError(
      "invalid_state",
      "There is no published build of the agreed version to send through puddlerouter yet.",
    );
  }
  if (specKind(builtFrom(request, current.result)!.content) === "app") {
    throw new DomainError(
      "invalid_state",
      "This is an app spec, which isn't answered through puddlerouter: record an acceptance test instead.",
    );
  }
  const published = current.result.published.version;
  if (test.version !== published) {
    throw new DomainError(
      "invalid_input",
      `The current build published version ${published}; test that version, not ${test.version}.`,
    );
  }
  const agreed = (builtFrom(request, current.result)?.content.recipe
    ?.examples ?? []).map((e) => e.phrase);
  const seen = new Set<string>();
  for (const { phrase } of test.results) {
    if (!agreed.includes(phrase)) {
      throw new DomainError(
        "invalid_input",
        `"${phrase}" isn't one of the agreed examples.`,
      );
    }
    if (seen.has(phrase)) {
      throw new DomainError(
        "invalid_input",
        `"${phrase}" is in the test twice.`,
      );
    }
    seen.add(phrase);
  }
  const results = test.results.map(({ phrase, outcome, note }) => ({
    phrase,
    outcome,
    note: note?.trim() || null,
  }));
  // A retry of the same test changes nothing, as with build results.
  const last = routerTestFor(request, test.version);
  if (last && canonicalJson(last.results) === canonicalJson(results)) {
    return request;
  }
  const recorded: Request = {
    ...request,
    routerTests: [...(request.routerTests ?? []), {
      version: test.version,
      results,
      recordedBy: actor.userId,
      recordedAt: at,
    }],
  };
  return settle(request, recorded, actor, at);
}

/**
 * Records the outcome owner trying an app spec's published version against
 * each agreed acceptance criterion, as a router test does for a recipe. It
 * replaces their last test of that version, and releases the request once
 * every criterion passed; a test that no longer passes takes a released
 * request back to building.
 */
export function recordAcceptanceTest(
  request: Request,
  actor: Person,
  test: {
    version: string;
    results: {
      criterionId: string;
      outcome: AcceptanceTestOutcome;
      note?: string;
    }[];
  },
  at: string,
): Request {
  requirePermission(request, actor, "recordAcceptanceTest");
  const current = currentBuild(request);
  if (
    (request.status !== "building" && request.status !== "released") ||
    !current?.result.published
  ) {
    throw new DomainError(
      "invalid_state",
      "Nothing of the agreed version has been published or delivered to test yet.",
    );
  }
  const spec = builtFrom(request, current.result)!.content;
  if (specKind(spec) !== "app") {
    throw new DomainError(
      "invalid_state",
      "This is a recipe spec: record a puddlerouter test of its phrases instead.",
    );
  }
  const published = current.result.published.version;
  if (test.version !== published) {
    throw new DomainError(
      "invalid_input",
      `The current build published version ${published}; test that version, not ${test.version}.`,
    );
  }
  const agreed = spec.acceptanceCriteria.map((c) => c.id);
  const seen = new Set<string>();
  for (const { criterionId } of test.results) {
    if (!agreed.includes(criterionId)) {
      throw new DomainError(
        "invalid_input",
        `${criterionId} isn't one of the agreed acceptance criteria.`,
      );
    }
    if (seen.has(criterionId)) {
      throw new DomainError(
        "invalid_input",
        `${criterionId} is in the test twice.`,
      );
    }
    seen.add(criterionId);
  }
  const results = test.results.map(({ criterionId, outcome, note }) => ({
    criterionId,
    outcome,
    note: note?.trim() || null,
  }));
  // A retry of the same test changes nothing, as with router tests.
  const last = acceptanceTestFor(request, test.version);
  if (last && canonicalJson(last.results) === canonicalJson(results)) {
    return request;
  }
  const recorded: Request = {
    ...request,
    acceptanceTests: [...(request.acceptanceTests ?? []), {
      version: test.version,
      results,
      recordedBy: actor.userId,
      recordedAt: at,
    }],
  };
  return settle(request, recorded, actor, at);
}
