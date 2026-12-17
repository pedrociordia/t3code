import type { ProjectIconColor } from "@t3tools/contracts";
import { nestedParentKey } from "@t3tools/client-runtime/state/thread-nesting";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  isOfficeAuxiliary,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import type { OfficeIdentity } from "@t3tools/shared/officeIdentity";

import { officeStanding } from "../office/officePage.logic";
import { officeTint } from "./OfficeAvatar";

/** Only a project named in the worker title belongs here. The workspace may span many projects. */
export function officeWorkerLabel(worker: Extract<OfficeIdentity, { kind: "agent" }>) {
  const name = worker.number === null ? worker.name : `${worker.name} ${worker.number}`;
  let task = worker.task.trim();
  const customer = worker.customer?.trim();
  if (customer) {
    const suffix = `[${customer}]`;
    while (task.endsWith(suffix)) task = task.slice(0, -suffix.length).trimEnd();
    for (const prefix of [`${customer} · `, `${suffix} `]) {
      if (task.startsWith(prefix)) task = task.slice(prefix.length).trimStart();
    }
  }
  const project = customer && customer.toLowerCase() !== "developer" ? customer : null;
  return {
    name,
    project,
    task,
    title: [project ? `${name} [${project}]` : name, task].filter(Boolean).join(" - "),
  };
}

// Pedro reads a customer by its color before its name. Matched on the first word, case aside.
const OFFICE_CUSTOMER_COLORS: ReadonlyArray<readonly [string, ProjectIconColor]> = [
  ["polargate", "blue"],
  ["verisure", "red"],
  ["ione", "orange"],
  ["estevano", "emerald"],
];

/** The color a customer's name takes in the office, or null for the plain label color. */
export function officeCustomerColor(customer: string): ProjectIconColor | null {
  const word = customer.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  return OFFICE_CUSTOMER_COLORS.find(([prefix]) => word.startsWith(prefix))?.[1] ?? null;
}

export type OfficeRoomEdge = "only" | "first" | "middle" | "last";
export interface OfficeRoomRow {
  readonly tint: ProjectIconColor;
  readonly edge: OfficeRoomEdge;
  /** Levels below the director, whose row starts the room. */
  readonly depth: number;
  /** The director whose row starts the room. Then its members need not name the department. */
  readonly directorKey: string | null;
}

/**
 * The department room each listed row draws in: a director and the rows under it, at any depth.
 * Agents listed away from their director share a room with their neighbors of the same department.
 * `rows` are the drawn rows of one list, in order.
 */
export function officeRoomRows(
  rows: ReadonlyArray<{
    readonly key: string;
    readonly depth: number;
    readonly identity: OfficeIdentity | null;
    readonly departmentId: string | null;
  }>,
): ReadonlyMap<string, OfficeRoomRow> {
  const rooms: Array<{
    tint: ProjectIconColor;
    depth: number;
    led: boolean;
    departmentId: string | null;
    members: (typeof rows)[number][];
  }> = [];
  let room: (typeof rooms)[number] | undefined;
  for (const row of rows) {
    const { identity, depth, departmentId } = row;
    if (identity?.kind === "director") {
      room = { tint: officeTint(identity), depth, led: true, departmentId, members: [] };
      rooms.push(room);
    } else if (
      room === undefined ||
      depth <= room.depth ||
      (!room.led && depth === room.depth + 1 && departmentId !== room.departmentId)
    ) {
      room = undefined;
      if (identity?.kind === "agent") {
        room = {
          tint: officeTint(identity),
          depth: depth - 1,
          led: false,
          departmentId,
          members: [],
        };
        rooms.push(room);
      }
    }
    room?.members.push(row);
  }
  return new Map(
    rooms.flatMap(({ tint, depth, led, members }) =>
      members.map(({ key, depth: rowDepth }, index) => {
        const first = index === 0;
        const last = index === members.length - 1;
        const edge = first ? (last ? "only" : "first") : last ? "last" : "middle";
        const directorKey = led ? members[0]!.key : null;
        return [key, { tint, edge, depth: rowDepth - depth, directorKey }] as const;
      }),
    ),
  );
}

/**
 * The agents whose directors lead up to a trainer, by thread key. An agent keeps its desk once its
 * work is settled, and when another agent launched it, so the list shows it either way.
 */
export function officeAgentKeys<
  T extends Pick<EnvironmentThreadShell, "environmentId" | "id" | "nestedUnderThreadId">,
>(
  threads: readonly T[],
  leadKeys: ReadonlySet<string>,
  input: {
    readonly identityOf: (thread: T) => OfficeIdentity | null;
    /** Archived threads left the office, and a thread put away takes the agents under it along. */
    readonly isAway: (thread: T, identity: OfficeIdentity) => boolean;
  },
): ReadonlySet<string> {
  const agentKeys = new Set<string>();
  if (leadKeys.size === 0) return agentKeys;
  const members = new Map(
    threads.flatMap((thread) => {
      const identity = input.identityOf(thread);
      return identity === null || input.isAway(thread, identity)
        ? []
        : [
            [
              scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
              { kind: identity.kind, parentKey: nestedParentKey(thread) },
            ] as const,
          ];
    }),
  );
  for (const [key, { kind }] of members) {
    if (kind !== "agent") continue;
    const seen = new Set<string>();
    let above: string | null = key;
    while (above !== null && !seen.has(above) && !leadKeys.has(above)) {
      seen.add(above);
      above = members.get(above)?.parentKey ?? null;
    }
    if (above !== null && leadKeys.has(above)) agentKeys.add(key);
  }
  return agentKeys;
}

export type OfficeTeamStanding = "working" | "stopped";

/** What goes on under each director with someone busy: a closed department still shows it. */
export function officeTeamStandings(
  threads: readonly EnvironmentThreadShell[],
  directorKeys: ReadonlySet<string>,
): ReadonlyMap<string, OfficeTeamStanding> {
  const standings = new Map<string, OfficeTeamStanding>();
  if (directorKeys.size === 0) return standings;
  // Attribute activity through the execution chain. An inherited visual nest
  // is never a fallback for a missing launcher, even after a reconnect.
  const keyOf = (thread: EnvironmentThreadShell) =>
    scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
  const parentKeys = new Map<string, string | null>();
  for (const thread of threads) {
    if (thread.archivedAt !== null) continue;
    const parent = thread.lineage?.parentThreadId;
    parentKeys.set(
      keyOf(thread),
      thread.source && isOfficeAuxiliary(thread.source)
        ? parent == null
          ? null
          : scopedThreadKey(scopeThreadRef(thread.environmentId, parent))
        : nestedParentKey(thread),
    );
  }
  for (const thread of threads) {
    let above = parentKeys.get(keyOf(thread)) ?? null;
    if (above === null) continue;
    const { working, stopped } = officeStanding(thread);
    if (!working && !stopped) continue;
    const seen = new Set<string>();
    while (above !== null && !seen.has(above) && !directorKeys.has(above)) {
      seen.add(above);
      above = parentKeys.get(above) ?? null;
    }
    if (above === null || !directorKeys.has(above)) continue;
    if (stopped) standings.set(above, "stopped");
    else if (!standings.has(above)) standings.set(above, "working");
  }
  return standings;
}

const seatedClones = new WeakMap<EnvironmentThreadShell, EnvironmentThreadShell>();

/** Display the seat hierarchy even when a legacy link points to a different
 * department or an ordinary chat. Never rewrite storage or choose among duplicate seats. */
export function seatOfficeThreads(
  threads: readonly EnvironmentThreadShell[],
  seatOf: (thread: EnvironmentThreadShell) => {
    readonly kind: OfficeIdentity["kind"] | undefined;
    readonly departmentId: string | null;
  },
): readonly EnvironmentThreadShell[] {
  const present = threads
    .filter((t) => t.archivedAt === null)
    .map((thread) => ({ thread, ...seatOf(thread) }));
  const desks = new Map<string, EnvironmentThreadShell["id"] | null>();
  const desk = (thread: EnvironmentThreadShell, departmentId: string | null) =>
    JSON.stringify([thread.environmentId, departmentId]);
  for (const { thread, kind, departmentId } of present) {
    if (kind !== "trainer" && (kind !== "director" || departmentId === null)) continue;
    const key = desk(thread, kind === "trainer" ? null : departmentId);
    desks.set(key, desks.has(key) ? null : thread.id);
  }
  const moved = new Map<EnvironmentThreadShell, EnvironmentThreadShell>();
  for (const { thread, kind, departmentId } of present) {
    if (kind === undefined) continue;
    const parent =
      kind === "agent"
        ? departmentId === null
          ? null
          : (desks.get(desk(thread, departmentId)) ?? null)
        : kind === "director"
          ? (desks.get(desk(thread, null)) ?? null)
          : null;
    if ((thread.nestedUnderThreadId ?? null) === parent && thread.group == null) continue;
    let clone = seatedClones.get(thread);
    if (!clone || clone.nestedUnderThreadId !== parent) {
      clone = { ...thread, nestedUnderThreadId: parent, group: null };
      seatedClones.set(thread, clone);
    }
    moved.set(thread, clone);
  }
  return moved.size === 0 ? threads : threads.map((thread) => moved.get(thread) ?? thread);
}

/** Takes the leads and every thread under them out of a list, at any depth. */
export function splitOfficeThreads(
  threads: readonly EnvironmentThreadShell[],
  leadKeys: ReadonlySet<string>,
) {
  if (leadKeys.size === 0) return { officeThreads: [], otherThreads: threads };
  const keyOf = (thread: EnvironmentThreadShell) =>
    scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
  const byKey = new Map(threads.map((thread) => [keyOf(thread), thread] as const));
  const underLead = (thread: EnvironmentThreadShell) => {
    const seen = new Set<string>();
    let key: string | null = keyOf(thread);
    while (key !== null && !seen.has(key)) {
      if (leadKeys.has(key)) return true;
      seen.add(key);
      const parent = byKey.get(key);
      key = parent ? nestedParentKey(parent) : null;
    }
    return false;
  };
  const office = new Set(threads.filter(underLead));
  return {
    officeThreads: threads.filter((thread) => office.has(thread)),
    otherThreads: threads.filter((thread) => !office.has(thread)),
  };
}
