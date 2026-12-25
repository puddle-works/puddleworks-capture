// The Reservoir sender, docs/hub/send.sh (ADR-0040), run with no network and
// no real swamp: SWAMP points at a stub that logs each call, and the stub
// directory is first on PATH so a bare `swamp` reaches a stub that fails.
import {
  assert,
  assertEquals,
  assertFalse,
  assertStringIncludes,
} from "@std/assert";
import { join } from "@std/path";

const script = join(import.meta.dirname!, "..", "docs", "hub", "send.sh");
const PATH = "/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin";
const TOKEN = "stub-token-never-printed";
// deno task test doesn't allow running programs, so these tests run only when
// bash is allowed (README, Develop): deno test --allow-run=bash … this file.
const ignore =
  (await Deno.permissions.query({ name: "run", command: "bash" })).state !==
    "granted";
const test = (name: string, fn: (t: Deno.TestContext) => Promise<void>) =>
  Deno.test({ name, ignore, fn });

// Answers list_requests with read.json and the hub's workflow with
// send.json, saving what it was given; anything else fails.
const STUB = `#!/usr/bin/env bash
dir=$(dirname "$0")
printf '%s\\n' "$*" >>"$dir/calls.log"
case "$1 $2" in
  "behavior run") cat "$dir/read.json" ;;
  "workflow run") cat >"$dir/sent.json"; cat "$dir/send.json" ;;
  *) echo "unexpected swamp call" >&2; exit 9 ;;
esac
`;

const SETTINGS = {
  CAPTURE_HUB: "wss://hub.invalid",
  CAPTURE_HUB_TOKEN: "",
  CAPTURE_MACHINE: "mac-desk",
  CAPTURE_AS: "builder@example.com",
};
type Name = keyof typeof SETTINGS;

const list = (truncated: boolean) =>
  JSON.stringify({
    result: {
      format: "puddleworks.dev/capture-request-list/v1",
      items: [{ id: "r1", number: 1, title: "x", status: "agreed" }],
      truncated,
    },
  });

async function run(
  settings: Partial<Record<Name, string>>,
  read = list(false),
  send = '{"status":"succeeded"}',
  state: Record<string, string> = {},
) {
  const dir = await Deno.makeTempDir({ prefix: "capture-hub-send-test-" });
  await Deno.mkdir(join(dir, "state"));
  for (const [name, text] of Object.entries(state)) {
    await Deno.writeTextFile(join(dir, "state", name), text);
  }
  for (const name of ["swamp", "stub-swamp"]) {
    const path = join(dir, name);
    await Deno.writeTextFile(
      path,
      name === "swamp" ? "#!/bin/sh\necho real swamp >&2\nexit 9\n" : STUB,
    );
    await Deno.chmod(path, 0o755);
  }
  await Deno.writeTextFile(join(dir, "read.json"), read);
  await Deno.writeTextFile(join(dir, "send.json"), send);
  await Deno.writeTextFile(join(dir, "token"), TOKEN);
  const env: Record<string, string> = {
    PATH: `${dir}:${PATH}`,
    TMPDIR: dir,
    SWAMP: join(dir, "stub-swamp"),
    CAPTURE_STATE: join(dir, "state"),
  };
  for (const [name, value] of Object.entries(settings)) {
    env[name] = name === "CAPTURE_HUB_TOKEN" ? join(dir, "token") : value!;
  }
  const out = await new Deno.Command("bash", {
    args: [script],
    cwd: dir,
    env,
    clearEnv: true,
    stdout: "piped",
    stderr: "piped",
  }).output();
  const text = (path: string) =>
    Deno.readTextFile(join(dir, path)).catch(() => null);
  const result = {
    code: out.code,
    stdout: new TextDecoder().decode(out.stdout),
    stderr: new TextDecoder().decode(out.stderr),
    calls: await text("calls.log"),
    sent: await text("sent.json"),
    checkpoint: await text("state/checkpoint"),
    lastFull: await text("state/last-full"),
  };
  await Deno.remove(dir, { recursive: true });
  return result;
}

test("send.sh refuses to start with no settings, calling nothing", async () => {
  const r = await run({});
  assertEquals(r.code, 1);
  assertStringIncludes(r.stderr, "Set CAPTURE_HUB to the address of the hub");
  assertEquals(r.calls, null);
});

test("send.sh names each missing setting and calls nothing", async (t) => {
  const needs: [Name, string][] = [
    ["CAPTURE_HUB", "Set CAPTURE_HUB to the address"],
    ["CAPTURE_HUB_TOKEN", "Set CAPTURE_HUB_TOKEN to the file"],
    ["CAPTURE_MACHINE", "Set CAPTURE_MACHINE to the hub login"],
    ["CAPTURE_AS", "Set CAPTURE_AS to the email of a builder"],
  ];
  for (const [missing, says] of needs) {
    await t.step(missing, async () => {
      const settings: Partial<Record<Name, string>> = { ...SETTINGS };
      delete settings[missing];
      const r = await run(settings);
      assertEquals(r.code, 1);
      assertStringIncludes(r.stderr, says);
      assertEquals(r.calls, null);
      assertEquals(r.checkpoint, null);
    });
  }
});

test("send.sh keeps its checkpoint and sends nothing when the list was cut short", async () => {
  const r = await run(SETTINGS, list(true));
  assertEquals(r.code, 1);
  assertStringIncludes(r.stderr, "not sent, checkpoint kept");
  assertEquals(r.calls?.trim().split("\n").length, 1);
  assertEquals(r.sent, null);
  assertEquals(r.checkpoint, null);
});

test("send.sh's first send is full, goes to the hub with the token file, and never prints the token", async () => {
  const r = await run(SETTINGS);
  assertEquals(r.code, 0, r.stderr);
  assertStringIncludes(r.stdout, "sent 1 request(s) as mac-desk (full=true)");
  const [read, send] = r.calls!.trim().split("\n");
  assertStringIncludes(read, "behavior run capture list_requests");
  assertStringIncludes(
    read,
    "--input as=builder@example.com --input scope=shared",
  );
  assertFalse(read.includes("changedSince"));
  assertStringIncludes(
    send,
    "workflow run @puddleworks/capture-hub-receive --stdin",
  );
  assertStringIncludes(send, "--server wss://hub.invalid --token-file ");
  const sent = JSON.parse(r.sent!);
  assertEquals(sent.machine, "mac-desk");
  assertEquals(sent.full, true);
  assertEquals(sent.list.format, "puddleworks.dev/capture-request-list/v1");
  assertEquals(sent.list.items.length, 1);
  assert(r.checkpoint && r.lastFull);
  for (const text of [r.stdout, r.stderr, r.calls!]) {
    assertFalse(text.includes(TOKEN));
  }
});

test("send.sh keeps its checkpoint when the hub refuses the send", async () => {
  const r = await run(
    SETTINGS,
    list(false),
    '{"status":"failed","error":"Refused: another machine"}',
  );
  assertEquals(r.code, 1);
  assertStringIncludes(r.stderr, "the hub's run ended failed; checkpoint kept");
  assertEquals(r.checkpoint, null);
});

test("send.sh's routine send reads changes since its checkpoint and isn't full", async () => {
  const since = "2026-12-25T10:00:00Z";
  const before = Math.floor(Date.now() / 1000);
  // A full send a minute ago, so the next full one is a day away.
  const r = await run(SETTINGS, list(false), '{"status":"succeeded"}', {
    checkpoint: `${since}\n`,
    "last-full": `${before - 60}\n`,
  });
  const after = Math.ceil(Date.now() / 1000);
  assertEquals(r.code, 0, r.stderr);
  assertStringIncludes(r.stdout, "sent 1 request(s) as mac-desk (full=false)");
  const [read] = r.calls!.trim().split("\n");
  assertStringIncludes(read, `--input changedSince=${since}`);
  assertEquals(JSON.parse(r.sent!).full, false);
  assertEquals(r.lastFull?.trim(), `${before - 60}`);
  // The next checkpoint is when this send started, less the 300 s overlap.
  const next = Date.parse(r.checkpoint!.trim()) / 1000;
  assert(next >= before - 300 && next <= after - 300, r.checkpoint!);
});
