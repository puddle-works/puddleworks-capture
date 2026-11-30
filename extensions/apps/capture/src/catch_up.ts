// Revisions and failed router tests recorded elsewhere, such as from Slack
// or the command line. The Slack app polls for them; the Capture app runs
// only as the person viewing it, so it looks at each data change: when one
// of their own one-person requests has moved on from what Capture last
// noted (stand-in-seen-<id>), it runs the step workflow's catchUp step, and
// Capture decides whether a stand-in answers (app_stand_in).
import type { Stored } from "../../../models/_lib/capture/ports.ts";
import { isClosed } from "../../../models/_lib/domain/lifecycle.ts";
import type { Person } from "../../../models/_lib/domain/model.ts";
import { heldByOnePerson } from "../../../models/_lib/domain/stand_in.ts";

/** What Capture last noted of a request, as app_stand_in writes it. */
export interface StandInSeen {
  status: string;
  routerTests: number;
}

/**
 * The requests `viewer` holds both roles of that have moved on since Capture
 * last noted them: a new router test or another status.
 */
export function catchUpsDue(
  requests: Stored[],
  people: Person[],
  seen: Map<string, StandInSeen>,
  viewer: Person,
): string[] {
  return requests.filter(({ request }) => {
    const noted = seen.get(request.id);
    return noted !== undefined &&
      request.outcomeOwnerId === viewer.userId &&
      request.status !== "draft" && !isClosed(request) &&
      heldByOnePerson(request, people) &&
      (noted.status !== request.status ||
        noted.routerTests !== (request.routerTests ?? []).length);
  }).map(({ request }) => request.id);
}
