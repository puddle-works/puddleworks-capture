// What the viewer renders its page from. Types only.
import type {
  BuildResultRecord,
  ExampleCheck,
  ExportRecord,
  LoggedBy,
  Message,
  Participant,
  RegistrySearch,
  RequestStatus,
  SpecificationVersion,
  Transition,
} from "../domain/model.ts";
import type { UsageDay, UsageRecord } from "../domain/usage.ts";
import type { OldHistory } from "./ports.ts";

export type { OldHistory, RequestStatus };

export interface PersonRef {
  userId: string;
  name: string;
}

/** Another request, as a link to it shows it. */
export interface RequestRef {
  id: string;
  number: number | null;
  title: string;
}

/** A request in the list. */
export interface WebSummary {
  id: string;
  /** What people call it, such as 12 for #12; null if saved before numbers. */
  number: number | null;
  title: string;
  status: RequestStatus;
  outcomeOwner: PersonRef;
  participantCount: number;
  openQuestionCount: number;
  /** The latest specification version, or null before there is one. */
  specificationVersion: number | null;
  /** Brought in from the old Puddleworks app. */
  imported: boolean;
  /** The request this one repeats, once closed as its duplicate. */
  duplicateOf: RequestRef | null;
  /** The requests closed as repeats of this one: it was asked this many more times. */
  duplicates: RequestRef[];
  /** Others who asked for the same thing, added with add_requester. */
  requesters: {
    name: string;
    sourceRef: string;
    note: string;
    addedAt: string;
  }[];
  createdAt: string;
  updatedAt: string;
}

/** A recorded build result, with how its examples came out. */
export interface WebBuildResult extends BuildResultRecord {
  recordedByName: string;
  /** The extension's registry page, once it is published. */
  registryUrl: string | null;
  examples: ExampleCheck[];
  /** What stops it being the release; empty when it is. */
  releaseProblems: string[];
}

/** One request with everything on it. */
export interface WebRequest extends WebSummary {
  initialDescription: string;
  currentProcess: string;
  /** The phrase the recipe must answer as asked, or null if none was given. */
  requestedPhrase: string | null;
  /** Who logged it for the outcome owner, and where from; null if they raised it. */
  loggedBy: LoggedBy | null;
  /** The registry search made when it was logged; null when none was. */
  registrySearch: RegistrySearch | null;
  closedReason: string | null;
  participants: Participant[];
  messages: Message[];
  specifications:
    (SpecificationVersion & { createdByName: string; problems: string[] })[];
  agreements: {
    specVersion: number;
    agreedBy: PersonRef;
    agreedAt: string;
    specHash: string;
  }[];
  exports: (ExportRecord & { exportedByName: string })[];
  /** The build that stands for the agreed version, or null before one. */
  build: WebBuildResult | null;
  /** Every build result recorded, oldest first. */
  buildResults: WebBuildResult[];
  transitions: (Transition & { byName: string })[];
  before: OldHistory | null;
  /** Each run that spent model tokens on it, newest first. */
  usage: (UsageRecord & { tokens: number })[];
}

/** Someone in the people list. */
export interface WebPerson {
  name: string;
  email: string;
  isBuilder: boolean;
}

/** Everything the list page shows. */
export interface WebOverview {
  requests: WebSummary[];
  people: WebPerson[];
  /** The model tokens spent on requests each of the last 7 days, today first. */
  usageDays: UsageDay[];
  /** When the viewer last read swamp data. */
  readAt: string;
}

/** What the event stream says: something changed, so read again. */
export interface WebEvent {
  type: "changed";
}
