// capture-snapshot/v1: everything Capture holds, as one JSON file. The
// export_snapshot method writes it, as Capture's old Node app did, and the
// import method brings it into swamp data, in this repository or another.
import { z } from "npm:zod@4.6.7";
import {
  type Person,
  PRINCIPAL_PATTERN,
  STAND_IN_ROLES,
} from "../domain/index.ts";
import type { Stored } from "./ports.ts";

const PersonSchema = z.object({
  userId: z.string().min(1),
  name: z.string(),
  email: z.string().min(1),
  isBuilder: z.boolean(),
  standIn: z.enum(STAND_IN_ROLES).optional(),
  // Whom they take steps for with Quick Agree; most people act for nobody.
  actsFor: z.string().min(1).optional(),
  // Their swamp serve login; snapshots before logins have none.
  principal: z.string().regex(PRINCIPAL_PATTERN).optional(),
});

// The request itself was checked by the domain when it was made; the import
// trusts its shape beyond the fields it reads.
const StoredSchema = z.object({
  request: z.looseObject({
    id: z.string().min(1),
    status: z.string(),
    outcomeOwnerId: z.string(),
    // The list page counts these, so a file with anything but a list is
    // refused (#151); older requests have none.
    requesters: z.array(z.looseObject({
      name: z.string(),
      sourceRef: z.string(),
    })).optional(),
  }),
  version: z.number().int().min(1),
  idempotencyKeys: z.array(z.object({ userId: z.string(), key: z.string() }))
    .default([]),
  before: z
    .object({
      name: z.string(),
      state: z.string(),
      transitions: z.array(
        z.object({
          from: z.string().nullable(),
          to: z.string(),
          at: z.string(),
          note: z.string().nullable(),
        }),
      ),
    })
    .nullable()
    .default(null),
  legacy: z.unknown().default(null),
  // The old Node app's snapshots have none.
  number: z.number().int().min(1).nullable().default(null),
});

export const SnapshotSchema = z.object({
  format: z.literal("capture-snapshot/v1"),
  exportedAt: z.string(),
  people: z.array(PersonSchema),
  requests: z.array(StoredSchema),
});

export interface Snapshot {
  format: "capture-snapshot/v1";
  exportedAt: string;
  people: Person[];
  // The Node app had no numbers; the import gives them out where missing.
  requests: (Omit<Stored, "number"> & { number?: number | null })[];
}

export interface ImportCounts {
  peopleAdded: number;
  peopleSkipped: number;
  /** Logins left off people brought in: already someone's here, or on a stand-in. */
  loginsDropped: number;
  /** Logins kept on people brought in. */
  loginsCarried: number;
  requestsAdded: number;
  requestsSkipped: number;
  /** Requests given a number: those brought in, and any here without one. */
  requestsNumbered: number;
}
