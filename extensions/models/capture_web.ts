/**
 * @puddleworks/capture/web — a read-only page showing Capture's requests
 *
 * `serve` shows every request of one `@puddleworks/capture/requests`
 * behavior on 127.0.0.1: the list grouped by your next step, and each request's
 * details, people, discussion, specification versions and history. It only
 * reads; every change goes through the requests behavior's methods. The page
 * is rendered as HTML on the server and reloads as the data changes; no
 * route serves request data as JSON.
 *
 * @module
 */
import { z } from "npm:zod@4.6.7";
import { VIEWER_ASSETS } from "./_lib/web/assets.ts";
import { serveViewer, type ViewerContext } from "./_lib/web/serve.ts";

/** The behavior's settings: which requests behavior to show. */
export const GlobalArgsSchema = z.object({
  requests: z.string().min(1).default("capture").describe(
    "The name of the @puddleworks/capture/requests behavior to show.",
  ),
});
/** The settings, as the serve method sees them. */
export type GlobalArgs = z.infer<typeof GlobalArgsSchema>;

/** The behavior type: serves the read-only Capture page. */
export const model = {
  type: "@puddleworks/capture/web",
  version: "2026.12.29.1",
  globalArguments: GlobalArgsSchema,
  // Moves existing instances' typeVersion along; the settings are unchanged.
  upgrades: [
    {
      toVersion: "2026.10.27.2",
      description: "Request numbers; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.10.27.3",
      description: "Every change is logged; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.10.27.4",
      description: "No settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.10.27.5",
      description: "Shows reviewers; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.10.27.6",
      description: "No settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.10.28.1",
      description:
        "Each stage shows its five latest requests; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.10.28.2",
      description: "No settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.10.28.3",
      description: "The page shows recipes; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.10.28.4",
      description: "No Exported status on the page; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.10.29.1",
      description:
        "Building and Released on the page, with each build; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.04.1",
      description:
        "The history shows changes to the details; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.09.1",
      description:
        "A Building request with no results says work has started; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.09.2",
      description:
        "The page shows effects, revision reasons and router evidence; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.10.1",
      description:
        "The build shows the published recipe and the outcome owner's router test; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.16.1",
      description:
        "Released with the requests behavior's JSON refusals; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.24.1",
      description:
        "Released with the Slack app and stand-in agents; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.24.2",
      description:
        "Released with the Capture app for the swamp dashboard; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.25.1",
      description:
        "The page's reader also gives the app Capture's records; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.27.1",
      description:
        "Released with the app's steps as the signed-in person; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.27.2",
      description:
        "Released with stand-in turns in the Capture app; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.27.3",
      description:
        "Released with one stand-in turn per request in the Capture app; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.27.4",
      description:
        "Released with the capture-latest-requests recipe workflow; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.01.1",
      description:
        "Released with Capture asking the Search behavior about new requests; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.04.1",
      description:
        "Released with Capture reading a build result that published several recipes; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.04.2",
      description:
        "Released with each stand-in turn's own timeout (standInTurnMinutes on the requests behavior); no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.06.1",
      description:
        "Released with the status recipe workflows (capture-latest-draft-requests, capture-latest-discussing-requests, capture-latest-agreed-requests); no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.06.2",
      description:
        "The page shows each request's model tokens and the last 7 days' totals; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.10.1",
      description:
        "Released with the requests behavior's 2026.12.10.1 changes; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.12.1",
      description:
        "Released with the requests behavior's 2026.12.12.1 changes: the page shows a delivery recorded by hand, and reads only the usage records it shows; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.14.1",
      description:
        "Released with the requests behavior's 2026.12.14.1 changes: a request's usage read that a newer read overtook is dropped, not kept over newer data; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.18.1",
      description:
        "Released with the requests behavior's 2026.12.18.1 changes: the page counts a request's added requesters in 'asked N times' and names them; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.18.2",
      description:
        "Released with the requests behavior's 2026.12.18.2 changes: the page shows a step Quick Agree took as '<agent> for <owner>'; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.18.3",
      description:
        "Released with the requests behavior's 2026.12.18.3 changes: the weekly triage; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.18.4",
      description:
        "Released with the requests behavior's 2026.12.18.4 changes: the page counts and names the requesters of repeats closed into a request; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.22.1",
      description:
        "Released with the requests behavior's 2026.12.22.1 changes: run_batch and batch_latest; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.24.1",
      description:
        "Released with the requests behavior's 2026.12.24.1 changes: the page names the owner Quick Agree acted for after a transfer; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.25.1",
      description:
        "Released with the requests behavior's 2026.12.25.1, which changes only the version; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.27.1",
      description:
        "Released with the requests behavior's 2026.12.27.1: a request's history shows when examples were added later to a published build (#166); no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.29.1",
      description:
        "Released with the requests behavior's 2026.12.29.1, which changes only the version here; no settings changed",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
  ],
  methods: {
    serve: {
      description:
        "Serve the Capture page on 127.0.0.1 until Ctrl-C: every request, read-only, reloaded as it changes",
      // Not a read method: it runs for the session, holding this instance's
      // lock, so it is its own type and never blocks the requests behavior.
      arguments: z.object({
        port: z.coerce.number().int().min(0).max(65535).default(0).describe(
          "The port on 127.0.0.1; 0, the default, picks a free one",
        ),
      }),
      execute: (
        args: { port: number },
        context: ViewerContext & { globalArgs: GlobalArgs },
      ) =>
        serveViewer(context, {
          port: args.port,
          requests: context.globalArgs.requests,
        }, VIEWER_ASSETS),
    },
  },
};
