import { officeWorkerLabel } from "./officeRooms";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { nestedParentKey } from "@t3tools/client-runtime/state/thread-nesting";
import type { OfficeIdentity } from "@t3tools/shared/officeIdentity";

import type { SidebarThreadSummary } from "../../types";

type OfficeThread = Pick<
  SidebarThreadSummary,
  "environmentId" | "id" | "nestedUnderThreadId" | "title" | "office" | "settledOverride"
>;

/** The customers each director's open agents work for, in list order, by the director's thread key. */
export function officeCustomersByDirector(
  threads: ReadonlyArray<OfficeThread>,
  identityOf: (thread: OfficeThread) => OfficeIdentity | null,
  isOpen: (thread: OfficeThread) => boolean,
): ReadonlyMap<string, string> {
  const members = new Map(
    threads.flatMap((thread) => {
      const identity = identityOf(thread);
      const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
      return identity === null
        ? []
        : [[key, { thread, identity, parentKey: nestedParentKey(thread) }] as const];
    }),
  );
  const customers = new Map<string, Set<string>>();
  for (const [key, { thread, identity, parentKey }] of members) {
    if (identity.kind !== "agent" || identity.customer === null || !isOpen(thread)) continue;
    const project = officeWorkerLabel(identity).project;
    if (!project) continue;
    // An agent can launch agents of its own, so its director may be several threads up.
    const seen = new Set([key]);
    let directorKey = parentKey;
    while (directorKey !== null && members.get(directorKey)?.identity.kind === "agent") {
      if (seen.has(directorKey)) break;
      seen.add(directorKey);
      directorKey = members.get(directorKey)?.parentKey ?? null;
    }
    if (directorKey === null || members.get(directorKey)?.identity.kind !== "director") continue;
    const listed = customers.get(directorKey) ?? new Set();
    customers.set(directorKey, listed.add(project));
  }
  return new Map([...customers].map(([key, names]) => [key, [...names].join(", ")]));
}
