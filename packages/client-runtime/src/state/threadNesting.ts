import { scopeThreadRef, scopedThreadKey } from "../environment/scoped.ts";
import type { EnvironmentThreadShell } from "./models.ts";

export type NestableThread = Pick<
  EnvironmentThreadShell,
  "environmentId" | "id" | "createdAt" | "nestedUnderThreadId" | "group"
>;

export interface ThreadNestRow<T> {
  readonly thread: T;
  readonly key: string;
  readonly depth: number;
  /** Every thread listed under this one, at any depth. */
  readonly descendantCount: number;
  /** The row has threads under it and the user closed it. */
  readonly collapsed: boolean;
  /** An ancestor is closed, so the row keeps its place and draws nothing. */
  readonly hidden: boolean;
}

const threadKeyOf = (thread: Pick<EnvironmentThreadShell, "environmentId" | "id">) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

/** The key of the thread this one lists under. A parent lives on the same environment. */
export function nestedParentKey(
  thread: Pick<EnvironmentThreadShell, "environmentId" | "nestedUnderThreadId">,
): string | null {
  return thread.nestedUnderThreadId
    ? scopedThreadKey(scopeThreadRef(thread.environmentId, thread.nestedUnderThreadId))
    : null;
}

export function hasNestedThreads(threads: readonly NestableThread[]): boolean {
  return threads.some((thread) => thread.nestedUnderThreadId);
}

/**
 * Lists each thread under a listed parent in its own thread group, so groups stay together.
 * Roots keep their order; siblings list by creation, or first by the lowest `rankOf` in their tree.
 * `visibleKey`, the open thread, stays shown under a closed ancestor.
 */
export function nestThreadList<T extends NestableThread>(
  threads: readonly T[],
  options: {
    readonly collapsedKeys?: ReadonlySet<string>;
    readonly visibleKey?: string | null;
    readonly rankOf?: (thread: T) => number;
    readonly compareSiblings?: (left: T, right: T) => number;
  } = {},
): ReadonlyArray<ThreadNestRow<T>> {
  const keys = threads.map(threadKeyOf);
  const byKey = new Map(threads.map((thread, index) => [keys[index]!, thread] as const));
  const children = new Map<string, T[]>();
  const roots: Array<readonly [T, string]> = [];
  threads.forEach((thread, index) => {
    const key = keys[index]!;
    const parentKey = nestedParentKey(thread);
    const parent = parentKey === null || parentKey === key ? undefined : byKey.get(parentKey);
    if (parentKey === null || parent === undefined || parent.group?.id !== thread.group?.id) {
      roots.push([thread, key]);
      return;
    }
    const siblings = children.get(parentKey);
    if (siblings) siblings.push(thread);
    else children.set(parentKey, [thread]);
  });
  const { rankOf } = options;
  const ranks = new Map<string, number>();
  const treeRank = (thread: T): number => {
    if (rankOf === undefined) return 0;
    const key = threadKeyOf(thread);
    const known = ranks.get(key);
    if (known !== undefined) return known;
    const own = rankOf(thread);
    // Set before its children, which a nesting cycle leads back here.
    ranks.set(key, own);
    const rank = Math.min(own, ...(children.get(key) ?? []).map(treeRank));
    ranks.set(key, rank);
    return rank;
  };
  for (const siblings of children.values()) {
    if (siblings.length > 1)
      siblings.sort(
        (left, right) =>
          treeRank(left) - treeRank(right) ||
          options.compareSiblings?.(left, right) ||
          Date.parse(left.createdAt) - Date.parse(right.createdAt),
      );
  }
  const collapsedKeys = options.collapsedKeys;
  const visibleKey = options.visibleKey ?? null;
  const rows: Array<ThreadNestRow<T>> = [];
  const emitted = new Set<string>();
  const visit = (thread: T, key: string, depth: number, underClosed: boolean): number => {
    if (emitted.has(key)) return 0;
    emitted.add(key);
    const index = rows.length;
    rows.push(undefined as never);
    const kids = children.get(key);
    const collapsed = kids !== undefined && collapsedKeys?.has(key) === true;
    let descendantCount = 0;
    for (const kid of kids ?? []) {
      const kidKey = threadKeyOf(kid);
      if (emitted.has(kidKey)) continue;
      descendantCount += 1 + visit(kid, kidKey, depth + 1, underClosed || collapsed);
    }
    rows[index] = {
      thread,
      key,
      depth,
      descendantCount,
      collapsed,
      hidden: underClosed && key !== visibleKey,
    };
    return descendantCount;
  };
  for (const [thread, key] of roots) visit(thread, key, 0, false);
  // Threads in a cycle have no root above them; each one left starts its own tree.
  threads.forEach((thread, index) => {
    if (!emitted.has(keys[index]!)) visit(thread, keys[index]!, 0, false);
  });
  return rows;
}

/** `threads` in nested order, or `threads` itself when nothing nests. */
export function nestedThreadOrder<T extends NestableThread>(threads: readonly T[]): readonly T[] {
  if (!hasNestedThreads(threads)) return threads;
  return nestThreadList(threads).map((row) => row.thread);
}
