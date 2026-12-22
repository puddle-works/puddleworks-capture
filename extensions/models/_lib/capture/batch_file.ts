// run_batch's file: a list of actions on requests, each with the arguments of
// the Capture method it is named after. This reads it and every spec file it
// names, and refuses the whole of it, with every problem, before anything is
// changed. Spec files are read from disk only: nothing is fetched while the
// run holds Capture's lock.
import { z } from "npm:zod@4.6.7";
import {
  BATCH_ACTIONS,
  type BatchActionName,
  DomainError,
  OutcomeSpecV1Schema,
  type SpecificationContent,
  SpecificationContentSchema,
} from "../domain/index.ts";

/** The most actions one file may hold. */
export const MOST_ACTIONS = 500;

const ref = z.union([
  z.number().int().min(1).transform(String),
  z.string().trim().min(1).max(100),
]);
const common = {
  /** The request's number (12 or "#12") or its id. */
  request: ref,
  /** The request's etag as get_request or list_requests gave it. */
  etag: z.string().min(1).max(100).optional(),
};
const path = z.string().trim().min(1).refine(
  (p) => !/^[a-z][a-z0-9+.-]*:\/\//i.test(p),
  "must be a file, not a URL.",
);
const words = z.string().max(2_000).default("");

const ActionSchema = z.discriminatedUnion("action", [
  z.strictObject({
    ...common,
    action: z.literal("edit_specification"),
    specification: path,
  }),
  z.strictObject({
    ...common,
    action: z.literal("revise_specification"),
    specification: path.optional(),
    basedOnVersion: z.number().int().min(1).optional(),
    outcomeSpec: path.optional(),
    reason: z.string().trim().min(1).max(2_000),
  }).superRefine((a, ctx) => {
    if ((a.specification === undefined) === (a.outcomeSpec === undefined)) {
      ctx.addIssue({
        code: "custom",
        message: "give either specification or outcomeSpec.",
      });
    } else if (
      a.specification !== undefined && a.basedOnVersion === undefined
    ) {
      ctx.addIssue({
        code: "custom",
        message:
          "specification needs basedOnVersion, the version the change starts from.",
      });
    }
  }),
  z.strictObject({ ...common, action: z.literal("propose") }),
  z.strictObject({ ...common, action: z.literal("submit") }),
  z.strictObject({ ...common, action: z.literal("withdraw"), reason: words }),
  z.strictObject({ ...common, action: z.literal("join_request") }),
  z.strictObject({
    ...common,
    action: z.literal("edit_details"),
    title: z.string().min(1).max(200).optional(),
    description: z.string().max(20_000).optional(),
    currentProcess: z.string().max(20_000).optional(),
  }).refine(
    (a) =>
      a.title !== undefined || a.description !== undefined ||
      a.currentProcess !== undefined,
    "give a title, description or currentProcess.",
  ),
  z.strictObject({
    ...common,
    action: z.literal("close_as_duplicate"),
    of: ref,
  }),
  z.strictObject({
    ...common,
    action: z.literal("request_changes"),
    note: words,
  }),
]);

type Written = z.infer<typeof ActionSchema>;
/** An action as run: its spec files read, in place of their paths. */
export type BatchAction =
  | Exclude<
    Written,
    { action: "edit_specification" } | { action: "revise_specification" }
  >
  | {
    action: "edit_specification";
    request: string;
    etag?: string;
    content: SpecificationContent;
  }
  | {
    action: "revise_specification";
    request: string;
    etag?: string;
    reason: string;
    basedOnVersion?: number;
    content?: SpecificationContent;
    outcomeSpec?: unknown;
  };

const issues = (error: z.ZodError) =>
  error.issues.map((i) =>
    i.path.length > 0 ? `${i.path.join(".")}: ${i.message}` : i.message
  ).join(" ");

async function readJson(file: string, shown: string): Promise<unknown> {
  let text: string;
  try {
    text = await Deno.readTextFile(file);
  } catch (e) {
    throw new Error(
      e instanceof Deno.errors.NotFound
        ? `there is no file ${shown}.`
        : `${shown} can't be read.`,
    );
  }
  try {
    return JSON.parse(text);
  } catch {
    // The parser's own message can quote the file, so it isn't passed on.
    throw new Error(`${shown} isn't valid JSON.`);
  }
}

/** Reads the batch file `given`, relative to `repoDir`, and all it names. */
export async function readBatchFile(
  given: string,
  repoDir: string,
): Promise<{ name: string; actions: BatchAction[] }> {
  const refuse = (problems: string[]): never => {
    throw new DomainError(
      "invalid_input",
      `The batch wasn't run, so nothing was changed. ${problems.join("\n")}`,
    );
  };
  const file = given.startsWith("/") ? given : `${repoDir}/${given}`;
  const folder = file.slice(0, file.lastIndexOf("/"));
  let raw: unknown;
  try {
    raw = await readJson(file, given);
  } catch (e) {
    return refuse([`In the batch file, ${(e as Error).message}`]);
  }
  const outer = z.strictObject({
    actions: z.array(z.unknown()).min(1).max(MOST_ACTIONS),
  }).safeParse(raw);
  if (!outer.success) return refuse([`The batch file: ${issues(outer.error)}`]);

  const problems: string[] = [];
  const actions: BatchAction[] = [];
  /** Each spec file is read once, however many actions name it. */
  const read = new Map<string, Promise<unknown>>();
  const spec = (p: string) => {
    const full = p.startsWith("/") ? p : `${folder}/${p}`;
    if (!read.has(full)) read.set(full, readJson(full, p));
    return read.get(full)!;
  };
  const content = async (p: string) => {
    const parsed = SpecificationContentSchema.safeParse(await spec(p));
    if (!parsed.success) {
      throw new Error(`${p} isn't a specification: ${issues(parsed.error)}`);
    }
    return parsed.data;
  };
  for (const [i, item] of outer.data.actions.entries()) {
    const name = (item as { action?: unknown } | null)?.action;
    const known = BATCH_ACTIONS.includes(name as BatchActionName);
    const says = (m: string) =>
      problems.push(`Action ${i + 1}${known ? ` (${name})` : ""}: ${m}`);
    if (!known) {
      says(`action must be one of ${BATCH_ACTIONS.join(", ")}.`);
      continue;
    }
    const parsed = ActionSchema.safeParse(item);
    if (!parsed.success) {
      says(issues(parsed.error));
      continue;
    }
    const a = parsed.data;
    try {
      if (a.action === "edit_specification") {
        const { specification, ...rest } = a;
        actions.push({ ...rest, content: await content(specification) });
      } else if (a.action === "revise_specification") {
        const { specification, outcomeSpec, ...rest } = a;
        if (specification !== undefined) {
          actions.push({ ...rest, content: await content(specification) });
        } else {
          const doc = await spec(outcomeSpec!);
          const checked = OutcomeSpecV1Schema.safeParse(doc);
          if (!checked.success) {
            throw new Error(
              `${outcomeSpec} isn't an outcome-spec/v1 document: ${
                issues(checked.error)
              }`,
            );
          }
          actions.push({ ...rest, outcomeSpec: doc });
        }
      } else actions.push(a);
    } catch (e) {
      says((e as Error).message);
    }
  }
  if (problems.length > 0) return refuse(problems);
  return { name: file.slice(file.lastIndexOf("/") + 1), actions };
}
