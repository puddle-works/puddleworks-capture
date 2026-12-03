import type { SpecificationContent } from "./model.ts";

/**
 * Whether the spec takes the light Define: low risk and small, so the
 * outcome owner agrees acceptance criteria and effects only.
 */
export function isLight(content: SpecificationContent): boolean {
  return content.risk === "low" && content.complexity === "small";
}

/** Whether the spec is risky enough to need security, approvers, environment and operations said. */
export function needsAssurance(content: SpecificationContent): boolean {
  return content.risk === "medium" || content.risk === "high";
}

/**
 * What proportionate Define asks of a spec, in plain words. A spec that says
 * neither risk nor size is held to the full spec, as before, and nothing
 * more. One that says them must also say its effects, and one at medium or
 * high risk must say how it is kept safe, who approves it, where it runs and
 * what is expected of it once running.
 */
export function defineProblems(content: SpecificationContent): string[] {
  const { risk, complexity } = content;
  if (risk === undefined && complexity === undefined) return [];
  if (risk === undefined || complexity === undefined) {
    return [
      "Say both how risky it is (risk: low, medium or high) and how big it is (complexity: small or large), or neither.",
    ];
  }
  const problems: string[] = [];
  if (!content.effects) {
    problems.push(
      "Say whether it only reads or changes things (effects): the outcome owner agrees to them.",
    );
  }
  if (!needsAssurance(content)) return problems;
  const said = (items?: string[]) => (items ?? []).some((i) => i.trim());
  const why = `At ${risk} risk`;
  if (!said(content.security)) {
    problems.push(`${why}, say what it must keep safe, and how (security).`);
  }
  if (!said(content.approvers)) {
    problems.push(
      `${why}, say who else must approve it besides the outcome owner (approvers).`,
    );
  }
  if (!content.environment?.trim()) {
    problems.push(`${why}, say where it runs (environment).`);
  }
  if (!said(content.operationalExpectations)) {
    problems.push(
      `${why}, say what is expected of it once it is running (operationalExpectations).`,
    );
  }
  return problems;
}
