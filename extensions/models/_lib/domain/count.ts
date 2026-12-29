// How many requests are in each stage (#925). Pure: the caller picks which
// requests count (those the person acting is on) and passes their statuses.
import { REQUEST_STATUSES, type RequestStatus } from "./model.ts";

/**
 * Each stage as a count's answer names it, in the order a request goes
 * through them. These are the words request #925 agreed ("Discussing"), not
 * the page's ("Being discussed").
 */
export const STAGE_NAMES: Record<RequestStatus, string> = {
  draft: "Draft",
  discussing: "Discussing",
  ready_for_agreement: "Ready for agreement",
  agreed: "Agreed",
  building: "Building",
  released: "Released",
  withdrawn: "Withdrawn",
  declined: "Declined",
  duplicate: "Duplicate",
};

/** One stage's count. */
export interface StageCount {
  stage: RequestStatus;
  name: string;
  requests: number;
}

/** A count for one stage, or for every stage. */
export interface RequestCount {
  /** The stage asked for; null for every stage. */
  stage: RequestStatus | null;
  /** How many requests are in the stages counted. */
  total: number;
  /** Each stage counted, in lifecycle order, zeros included. */
  stages: StageCount[];
  /** The stages in `stages` with at least one request. */
  nonEmpty: StageCount[];
}

/** Count `statuses` by stage, for `stage` alone or for every stage. No limit. */
export function countByStage(
  statuses: readonly RequestStatus[],
  stage?: RequestStatus,
): RequestCount {
  const counted = new Map<RequestStatus, number>();
  for (const status of statuses) {
    counted.set(status, (counted.get(status) ?? 0) + 1);
  }
  const stages = REQUEST_STATUSES
    .filter((s) => stage === undefined || s === stage)
    .map((s) => ({
      stage: s,
      name: STAGE_NAMES[s],
      requests: counted.get(s) ?? 0,
    }));
  return {
    stage: stage ?? null,
    total: stages.reduce((sum, s) => sum + s.requests, 0),
    stages,
    nonEmpty: stages.filter((s) => s.requests > 0),
  };
}
