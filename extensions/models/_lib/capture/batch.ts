// Runs a batch (run_batch): each action through the same use case as its
// single method, one after another, in the one method run that holds
// Capture's lock. It saves its record before the first action, about once a
// second while it runs, so batch_latest can answer meanwhile, and at the end.
// swamp keeps every save, so one after each action of a long batch would fill
// the disk. (It drops everything a killed run wrote, its actions and this
// record alike, so saving more often would keep nothing more.)
import {
  type BatchActionName,
  batchCounts,
  type BatchRun,
  type BatchRunAction,
  type BatchRunRequest,
  canRead,
  DomainError,
  expectedState,
  type Person,
} from "../domain/index.ts";
import type { BatchAction } from "./batch_file.ts";
import type { Stored } from "./ports.ts";
import { numberIn, requestEtag, type Services } from "./services.ts";

const NOT_FOUND = "There is no such request, or it isn't shared with you.";

const wordsOf = (e: unknown) => e instanceof Error ? e.message : String(e);

/** How long the record goes unsaved while a batch runs. */
const SAVE_EVERY_MS = 1_000;

/** One request of the batch, as the run knows it. */
interface Target {
  /** As the file first names it. */
  request: string;
  /** As last saved; undefined when there is no such request. */
  stored: Stored | undefined;
  /** As the run found it: its state, and the etag its actions are held to. */
  found: Stored | undefined;
  /** The names of its actions, in order. */
  actions: BatchActionName[];
  /** Its state couldn't be read back after the run. */
  unread: boolean;
  /** The earlier action that stops the rest on this request, or null. */
  stoppedAt: number | null;
}

export interface BatchDeps {
  services: Services;
  person: Person;
  /** Every request, as the run starts. */
  requests: Stored[];
  /** Saves the record. */
  save: (run: BatchRun) => Promise<void>;
  /** A request as stored now, not as this run remembers it. */
  readBack: (id: string) => Promise<Stored | undefined>;
  clock: () => string;
}

export async function runBatch(
  { name, actions }: { name: string; actions: BatchAction[] },
  { services, person, requests, save, readBack, clock }: BatchDeps,
): Promise<BatchRun> {
  const as = person.email;
  const byId = new Map(requests.map((s) => [s.request.id, s]));
  const byNumber = new Map(
    requests.filter((s) => s.number !== null).map((s) => [s.number!, s]),
  );
  const find = (ref: string) => {
    const number = numberIn(ref);
    return number === undefined ? byId.get(ref) : byNumber.get(number);
  };
  const readable = (s: Stored | undefined): s is Stored =>
    s !== undefined && canRead(s.request, person);

  const targets = new Map<string, Target>();
  const targetOf = (ref: string, action: BatchActionName): Target => {
    const stored = find(ref);
    // One the person can't read goes by the name given, so two names for it
    // aren't shown to be one request.
    const key = readable(stored)
      ? `id ${stored.request.id}`
      : `as given ${numberIn(ref) ?? ref}`;
    const target = targets.get(key) ??
      {
        request: ref,
        stored,
        found: stored,
        actions: [],
        unread: false,
        stoppedAt: null,
      };
    target.actions.push(action);
    targets.set(key, target);
    return target;
  };
  const steps = actions.map((action, i) => ({
    action,
    position: i + 1,
    target: targetOf(action.request, action.action),
    outcome: "not_run" as BatchRunAction["outcome"],
    reason: null as string | null,
  }));

  const startedAt = clock();
  /** The record as things stand, with nothing of a request the person can't read. */
  const record = (
    finished: { at: string } | null,
    stopped: string | null,
  ): BatchRun => {
    const shown = (t: Target) =>
      readable(t.stored)
        ? {
          id: t.stored.request.id,
          number: t.stored.number,
          title: t.stored.request.title,
        }
        : { id: null, number: null, title: null };
    const listed: BatchRunAction[] = steps.map((s) => ({
      position: s.position,
      request: s.action.request,
      ...shown(s.target),
      action: s.action.action,
      outcome: s.outcome,
      reason: s.reason,
    }));
    return {
      format: "puddleworks.dev/capture-batch-run/v1",
      batch: name,
      ranAs: as,
      startedAt,
      finishedAt: finished?.at ?? null,
      stopped,
      counts: batchCounts(listed),
      actions: listed,
      requests: [...targets.values()].map((t): BatchRunRequest => {
        const seen = readable(t.stored);
        const before = seen ? t.found!.request.status : null;
        return {
          request: t.request,
          ...shown(t),
          before,
          expected: expectedState(t.actions, before),
          actual: finished && seen && !t.unread
            ? t.stored!.request.status
            : null,
        };
      }),
    };
  };

  /** Why this action isn't tried, with its outcome; null to try it. */
  const held = (
    a: BatchAction,
    t: Target,
  ): { outcome: "skipped" | "failed"; reason: string } | null => {
    if (t.stoppedAt !== null) {
      return {
        outcome: "skipped",
        reason:
          `Action ${t.stoppedAt} on the same request wasn't done, so this wasn't tried.`,
      };
    }
    const seen = readable(t.stored);
    // Any builder may close a draft as a repeat, also one they can't read.
    const closes = a.action === "close_as_duplicate" && person.isBuilder &&
      t.stored !== undefined;
    // Before the etag, so a right or wrong one can't tell a hidden draft
    // from a request that isn't there.
    if (!seen && !closes) return { outcome: "failed", reason: NOT_FOUND };
    const now = requestEtag(t.found!);
    if (a.etag !== undefined && a.etag !== now) {
      return {
        outcome: "skipped",
        reason: seen
          ? `The request changed since it was read: its etag was ${now}, not ${a.etag}.`
          : "The request's etag doesn't match.",
      };
    }
    return null;
  };

  const act = (a: BatchAction, id: string): Promise<Stored> => {
    switch (a.action) {
      case "edit_specification":
        return services.editSpecification(
          as,
          id,
          { content: a.content, basedOnMessageIds: [] },
          null,
        );
      case "revise_specification":
        return services.reviseSpecification(as, id, {
          reason: a.reason,
          ...(a.content !== undefined && { content: a.content }),
          ...(a.outcomeSpec !== undefined && { outcomeSpec: a.outcomeSpec }),
          ...(a.basedOnVersion !== undefined &&
            { basedOnVersion: a.basedOnVersion }),
        });
      case "propose":
        return services.propose(as, id);
      case "submit":
        return services.submit(as, id);
      case "withdraw":
        return services.withdraw(as, id, a.reason);
      case "join_request":
        return services.join(as, id);
      case "edit_details":
        return services.editDetails(as, id, {
          ...(a.title !== undefined && { title: a.title }),
          ...(a.description !== undefined &&
            { initialDescription: a.description }),
          ...(a.currentProcess !== undefined &&
            { currentProcess: a.currentProcess }),
        });
      case "close_as_duplicate":
        return services.closeAsDuplicate(as, id, a.of);
      case "request_changes":
        return services.requestChanges(as, id, a.note);
    }
  };

  /** When the record was last saved, in ms. */
  let savedAt = Date.parse(startedAt);
  await save(record(null, null));
  let error: unknown;
  let stopped: string | null = null;
  /** Keeps the first error that isn't a refusal: the run ends with it. */
  const stop = (e: unknown) => {
    error ??= e;
    stopped ??= wordsOf(e);
  };
  for (const step of steps) {
    const { action, target } = step;
    const reason = held(action, target);
    if (reason) Object.assign(step, reason);
    else {
      try {
        target.stored = await act(action, target.stored!.request.id);
        step.outcome = "done";
      } catch (e) {
        step.reason = wordsOf(e);
        if (!(e instanceof DomainError)) {
          step.outcome = "failed";
          stop(e);
          break;
        }
        step.outcome = e.code === "invalid_state" ? "skipped" : "failed";
      }
    }
    // A spec that wasn't applied must not be followed by proposing the old
    // one, and a request that changed or refused isn't touched again. Only a
    // step that doesn't fit the state lets the next one try.
    const wroteSpec = action.action === "edit_specification" ||
      action.action === "revise_specification";
    if (
      step.outcome !== "done" && target.stoppedAt === null &&
      (wroteSpec || reason !== null || step.outcome === "failed")
    ) {
      target.stoppedAt = step.position;
    }
    const now = Date.parse(clock());
    if (now - savedAt >= SAVE_EVERY_MS) {
      savedAt = now;
      try {
        await save(record(null, null));
      } catch (e) {
        stop(e);
        break;
      }
    }
  }
  for (const t of targets.values()) {
    // Nothing was done to one the person still can't read, and an error from
    // reading it could name it.
    if (!readable(t.stored)) continue;
    try {
      t.stored = await readBack(t.stored.request.id);
    } catch (e) {
      t.unread = true;
      stop(e);
    }
  }
  const run = record({ at: clock() }, stopped);
  // What stopped the run is what to report, also if the record can't be saved.
  await save(run).catch((e) => {
    throw error ?? e;
  });
  if (error !== undefined) throw error;
  return run;
}
