import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  resolveThreadListStatus,
  type ThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";

import type { resolveSidebarThreadStatus } from "../sidebar/SidebarThreadRow";
import type { OfficeScreen } from "./OfficeScreenGlyph";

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

export const threadNeedsYou = (status: ThreadListStatus) => NEEDS_YOU.has(status);

/** How many of these threads work right now, and how many wait on the user. */
export function officeHeadcount(threads: ReadonlyArray<EnvironmentThreadShell>) {
  let working = 0;
  let needsYou = 0;
  for (const thread of threads) {
    const status = resolveThreadListStatus(thread);
    if (status === "working" || status === "preparing") working += 1;
    else if (threadNeedsYou(status)) needsYou += 1;
  }
  return { people: threads.length, working, needsYou };
}
