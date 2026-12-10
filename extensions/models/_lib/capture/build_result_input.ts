// record_build_result takes a build result, and revise_specification an
// outcome spec, as an object, JSON text, a file path (relative to the
// repository) or an https URL. This reads it, without checking it is one;
// the service does that.
import { DomainError, requestIdOf } from "../domain/index.ts";

export interface JsonInputDeps {
  /** Where a relative path is read from. */
  repoDir: string;
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  /** How long a fetch may take, answer and all; tests shorten it. */
  timeoutMs?: number;
}

/** What a fetch may take: anyone on the people list can give the URL. */
const FETCH_SECONDS = 30;
const MAX_BYTES = 1_000_000;
const MAX_REDIRECTS = 5;

const refuse = (message: string): never => {
  throw new DomainError("invalid_input", message);
};

/**
 * Fetches `start` over https only, following each redirect here rather than
 * in fetch, so a hop off https is refused before anything is sent to it.
 * The answer is read whole, up to MAX_BYTES, within the same time limit.
 */
async function fetchText(
  start: string,
  what: string,
  fetch: JsonInputDeps["fetch"],
  signal: AbortSignal,
): Promise<string> {
  const timedOut = (e: unknown) =>
    signal.aborted && e === signal.reason
      ? refuse(
        `${start} didn't answer within ${FETCH_SECONDS} seconds, so nothing was read.`,
      )
      : Promise.reject(e);
  let url = start;
  let response: Response;
  for (let hop = 0;; hop++) {
    response = await fetch(url, { redirect: "manual", signal }).catch(
      timedOut,
    );
    const location = response.headers.get("location");
    if (response.status < 300 || response.status > 399 || !location) break;
    await response.body?.cancel();
    if (hop === MAX_REDIRECTS) {
      refuse(`${start} redirected more than ${MAX_REDIRECTS} times.`);
    }
    let next = "";
    try {
      next = new URL(location, url).href;
    } catch {
      refuse(`${start} redirected to an address that isn't a URL.`);
    }
    if (!next.startsWith("https://")) {
      refuse(
        `${start} redirected to ${next}; a ${what} is fetched over https only.`,
      );
    }
    url = next;
  }
  if (!response.ok) {
    await response.body?.cancel();
    refuse(`${start} answered ${response.status}, not a ${what}.`);
  }
  const tooBig = () =>
    refuse(`${start} answered with more than 1 MB, too much for a ${what}.`);
  if (Number(response.headers.get("content-length")) > MAX_BYTES) {
    await response.body?.cancel();
    tooBig();
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for await (const chunk of response.body ?? []) {
      size += chunk.length;
      // Leaving the loop cancels the rest of the answer.
      if (size > MAX_BYTES) tooBig();
      chunks.push(chunk);
    }
  } catch (e) {
    if (e instanceof DomainError) throw e;
    await timedOut(e);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.length;
  }
  return new TextDecoder().decode(all);
}

function parseJson(text: string, what: string): unknown {
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new DomainError(
      "invalid_input",
      `The ${what} isn't JSON: ${(e as Error).message}`,
    );
  }
}

/**
 * Why a build result typed into an app for request `requestId` is refused,
 * or null. From an app it is never a path on the machine Capture runs on:
 * only JSON, which must be for that request, or an https URL.
 */
export function appBuildResultProblem(
  result: string,
  requestId: string,
): string | null {
  const given = result.trim();
  if (given.startsWith("{")) {
    let url = "";
    try {
      url = String(JSON.parse(given)?.source?.url ?? "");
    } catch {
      return "That build result isn't valid JSON.";
    }
    return requestIdOf(url) === requestId
      ? null
      : "That build result is for another request; record it from that request.";
  }
  return given.startsWith("https://")
    ? null
    : "Give the build result as its https URL or its JSON.";
}

export async function readJsonInput(
  value: unknown,
  { repoDir, fetch, timeoutMs }: JsonInputDeps,
  what = "build result",
): Promise<unknown> {
  if (typeof value !== "string") return value;
  const given = value.trim();
  if (given.startsWith("{")) return parseJson(given, what);
  if (given.startsWith("http://")) {
    throw new DomainError(
      "invalid_input",
      `Fetch a ${what} over https, not http.`,
    );
  }
  if (given.startsWith("https://")) {
    const text = await fetchText(
      given,
      what,
      fetch,
      AbortSignal.timeout(timeoutMs ?? FETCH_SECONDS * 1000),
    );
    try {
      return JSON.parse(text);
    } catch {
      // The parser's message quotes the answer, which may be anything.
      return refuse(
        `${given} didn't answer with JSON, so it isn't a ${what}.`,
      );
    }
  }
  const file = given.startsWith("/") ? given : `${repoDir}/${given}`;
  try {
    return parseJson(await Deno.readTextFile(file), what);
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) {
      throw new DomainError(
        "invalid_input",
        `There is no file ${given} in the repository.`,
      );
    }
    throw e;
  }
}
