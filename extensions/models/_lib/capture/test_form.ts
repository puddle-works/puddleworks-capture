// The outcome owner's test of the current build, as a form in Slack and the
// Capture app: one line per agreed phrase (a recipe's router test) or
// acceptance criterion (an app's acceptance test), each with an outcome and
// an optional note, and the version tried, which starts as the one the build
// published. Both surfaces draw it and read it back from here.
import {
  ACCEPTANCE_TEST_OUTCOMES,
  builtFrom,
  currentBuild,
  DomainError,
  type Request,
  ROUTER_TEST_OUTCOMES,
  specKind,
} from "../domain/index.ts";

export type OwnerTestStep = "recordRouterTest" | "recordAcceptanceTest";

export interface OwnerTestForm {
  step: OwnerTestStep;
  /** The version the current build published, to start the version box. */
  version: string;
  /** Each line's phrase or criterion id, and what it shows. */
  lines: { key: string; text: string }[];
  outcomes: { value: string; label: string }[];
}

const OUTCOME_WORDS: Record<string, string> = {
  answered: "Answered",
  "answered-after-yes": "Answered after a yes",
  "not-answered": "Not answered",
  passed: "Passed",
  failed: "Failed",
};

/** The test form for the request's current build, or null with none published. */
export function ownerTestForm(request: Request): OwnerTestForm | null {
  const current = currentBuild(request);
  const version = current?.result.published?.version;
  const spec = current && builtFrom(request, current.result)?.content;
  if (!version || !spec) return null;
  const app = specKind(spec) === "app";
  return {
    step: app ? "recordAcceptanceTest" : "recordRouterTest",
    version,
    lines: app
      ? spec.acceptanceCriteria.map((c) => ({
        key: c.id,
        text: `${c.id}: ${c.text}`,
      }))
      : (spec.recipe?.examples ?? []).map((e) => ({
        key: e.phrase,
        text: e.phrase,
      })),
    outcomes: (app ? ACCEPTANCE_TEST_OUTCOMES : ROUTER_TEST_OUTCOMES).map((
      value,
    ) => ({ value, label: OUTCOME_WORDS[value] })),
  };
}

/**
 * The results to record from what was picked for each line, in order.
 * Refused unless every line has an outcome.
 */
export function ownerTestResults(
  form: OwnerTestForm,
  picked: { outcome: string; note: string }[],
): Record<string, string>[] {
  const missing = form.lines.filter((_, i) => !picked[i]?.outcome);
  if (missing.length > 0) {
    throw new DomainError(
      "invalid_input",
      `Give every line an outcome before saving: ${
        missing.map((l) => l.text).join("; ")
      }.`,
    );
  }
  const key = form.step === "recordRouterTest" ? "phrase" : "criterionId";
  return form.lines.map((line, i) => {
    const note = picked[i].note.trim();
    return {
      [key]: line.key,
      outcome: picked[i].outcome,
      ...(note && { note }),
    };
  });
}
