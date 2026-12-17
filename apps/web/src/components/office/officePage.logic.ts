import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  resolveThreadListStatus,
  type ThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";

import type { resolveSidebarThreadStatus } from "../sidebar/SidebarThreadRow";
import type { OfficeScreen } from "./OfficeScreenGlyph";

export const OPEN_STORAGE_KEY = "t3code:director-panel-open:v1";
export const directorPanelKey = (environmentId: string, threadId: string) =>
  JSON.stringify([OPEN_STORAGE_KEY, environmentId, threadId]);

export const officeThreadRef = (thread: EnvironmentThreadShell) => {
  const scoped = scopeThreadRef(thread.environmentId, thread.id);
  return { scoped, key: scopedThreadKey(scoped) };
};

type TopStatus = NonNullable<ReturnType<typeof resolveSidebarThreadStatus>["topStatus"]>;

const SCREEN_BY_STATUS: Record<TopStatus["icon"], OfficeScreen> = {
  connection: "off",
  working: "working",
  waiting: "waiting",
  input: "needsYou",
  action: "needsYou",
  request: "needsYou",
  approval: "needsYou",
  failed: "failed",
  done: "done",
  woke: "idle",
};

export const officeScreenOf = (icon: TopStatus["icon"] | undefined): OfficeScreen =>
  icon === undefined ? "idle" : SCREEN_BY_STATUS[icon];

const NEEDS_YOU: ReadonlySet<ThreadListStatus> = new Set([
  "approval",
  "input",
  "action",
  "request",
  "failed",
  "limited",
]);

const NO_ASKS: ReadonlyArray<string> = [];
export const timeOf = (iso: string | null) => (iso === null ? 0 : Date.parse(iso));

/** Whether this thread works or waits on the user, the one answer behind every count and light. */
export function officeStanding(thread: EnvironmentThreadShell) {
  const status = resolveThreadListStatus(thread);
  if (status === "working" || status === "preparing" || status === "waiting") {
    return { working: true, stopped: false, needsYou: false, asks: NO_ASKS };
  }
  const { latestUserAuthoredMessageAt, officeReport } = thread;
  const latestUserMessageAt =
    latestUserAuthoredMessageAt === undefined
      ? thread.latestUserMessageAt
      : latestUserAuthoredMessageAt;
  // Writing to the thread after its report is how the user answers what it asked.
  const asks =
    officeReport !== undefined && timeOf(latestUserMessageAt) <= timeOf(officeReport.at)
      ? officeReport.needsUser
      : NO_ASKS;
  const stopped = NEEDS_YOU.has(status);
  return { working: false, stopped, needsYou: stopped || asks.length > 0, asks };
}

/** Whoever works lists first, then whoever is stuck halfway, then everyone at rest. */
export function officeRank(thread: EnvironmentThreadShell): number {
  const { working, stopped } = officeStanding(thread);
  return working ? 0 : stopped ? 1 : 2;
}

/**
 * At rest an agent steps back behind whoever works. A question left in its last report does not
 * keep it up: most reports carry one.
 */
export const officeAtRest = (thread: EnvironmentThreadShell) => officeRank(thread) === 2;

/** How many of these threads work right now, and how many wait on the user. */
export function officeHeadcount(threads: ReadonlyArray<EnvironmentThreadShell>) {
  const standings = threads.map(officeStanding);
  return {
    people: threads.length,
    working: standings.filter(({ working }) => working).length,
    needsYou: standings.filter(({ needsYou }) => needsYou).length,
  };
}

const titleOrder = new Intl.Collator(undefined, { numeric: true });
export const byOfficeTitle = (left: EnvironmentThreadShell, right: EnvironmentThreadShell) =>
  titleOrder.compare(left.title, right.title);
