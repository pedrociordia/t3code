import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  hasNestedThreads,
  nestThreadList,
  type ThreadNestRow,
} from "@t3tools/client-runtime/state/thread-nesting";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { ChevronDownIcon } from "lucide-react";
import { useEffect } from "react";

import { cn } from "~/lib/utils";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useStableCallback } from "../../hooks/useStableCallback";
import { Button } from "../ui/button";
import type { OfficeTeamStanding } from "./officeRooms";

const COLLAPSED_NESTS_KEY = "t3code:sidebar:collapsed-nests";
const OPEN_DEPARTMENTS_KEY = "t3code:sidebar:open-departments";
const NestKeys = Schema.Array(Schema.String);
const MAX_NEST_KEYS = 200;
const NO_NEST_KEYS: ReadonlyArray<string> = [];

function useNestKeys(storageKey: string) {
  const [stored, setStored] = useLocalStorage(storageKey, NO_NEST_KEYS, NestKeys);
  const update = (threadKey: string, action: "toggle" | "add" = "toggle") => {
    setStored((keys) => {
      if (!keys.includes(threadKey)) return [...keys, threadKey].slice(-MAX_NEST_KEYS);
      return action === "add" ? keys : keys.filter((key) => key !== threadKey);
    });
  };
  return { keys: new Set(stored), update };
}

/** Departments start closed. Other nests start open. Both remember each row independently. */
export function useSidebarFolds(directorKeys: ReadonlySet<string>, leadKeys: ReadonlySet<string>) {
  const collapsed = useNestKeys(COLLAPSED_NESTS_KEY);
  const open = useNestKeys(OPEN_DEPARTMENTS_KEY);
  const hasOpenDepartment = [...directorKeys].some((key) => open.keys.has(key));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep a wrapped keyboard label from moving the pointer target before release
  useEffect(() => {
    if (!hasOpenDepartment) return;
    let heldRow: Element | null = null;
    const release = () => {
      heldRow?.removeAttribute("data-hold-title");
      heldRow = null;
    };
    const rememberPress = () => {
      release();
      const active = document.activeElement;
      if (active?.matches("[data-sidebar-row]:focus-visible")) {
        heldRow = active;
        heldRow.setAttribute("data-hold-title", "");
      }
    };
    document.addEventListener("pointerdown", rememberPress, true);
    document.addEventListener("pointerup", release, true);
    document.addEventListener("pointercancel", release, true);
    return () => {
      release();
      document.removeEventListener("pointerdown", rememberPress, true);
      document.removeEventListener("pointerup", release, true);
      document.removeEventListener("pointercancel", release, true);
    };
  }, [hasOpenDepartment]);
  return {
    collapsedKeys: new Set([
      ...[...collapsed.keys].filter((key) => !directorKeys.has(key) && !leadKeys.has(key)),
      ...[...directorKeys].filter((key) => !open.keys.has(key)),
    ]),
    // Stable: every row takes it.
    toggleNest: useStableCallback((threadKey: string) => {
      if (directorKeys.has(threadKey)) open.update(threadKey);
      else if (!leadKeys.has(threadKey)) collapsed.update(threadKey);
    }),
    toggleDepartment: (threadKey: string) => {
      if (directorKeys.has(threadKey)) open.update(threadKey);
    },
    openDepartment: (threadKey: string) => {
      if (directorKeys.has(threadKey)) open.update(threadKey, "add");
    },
  };
}

/**
 * The tree rows of threads listed under another thread, by thread key. Each list nests on its
 * own, so a thread whose parent lists elsewhere is a root.
 */
export function sidebarNestRows(
  lists: ReadonlyArray<readonly EnvironmentThreadShell[]>,
  collapsedKeys: ReadonlySet<string>,
  routeKey: string | null,
) {
  const nestRows = new Map<string, ThreadNestRow<EnvironmentThreadShell>>();
  for (const list of lists) {
    if (!hasNestedThreads(list)) continue;
    for (const row of nestThreadList(list, { collapsedKeys, visibleKey: routeKey })) {
      if (row.depth > 0 || row.descendantCount > 0) nestRows.set(row.key, row);
    }
  }
  return nestRows;
}

/** Opens or closes the threads listed under a row. Closed, it shows how many it hides. */
export function SidebarNestToggle(props: {
  threadKey: string;
  count: number;
  collapsed: boolean;
  /** What the closed threads are up to, so closing them hides no one who works or waits. */
  standing?: OfficeTeamStanding | undefined;
  onToggle: (threadKey: string) => void;
}) {
  const gt = useGT();
  const standing = props.collapsed ? props.standing : undefined;
  const showLabel =
    standing === "working"
      ? gt`Show nested threads, some are working`
      : standing === "stopped"
        ? gt`Show nested threads, some are waiting for you`
        : gt`Show nested threads`;
  return (
    <Button
      size={props.collapsed ? "micro" : "icon-micro"}
      variant="ghost-muted"
      data-sidebar-nest-toggle=""
      aria-expanded={!props.collapsed}
      aria-label={props.collapsed ? showLabel : gt`Hide nested threads`}
      className="shrink-0"
      onClick={(event) => {
        event.stopPropagation();
        props.onToggle(props.threadKey);
      }}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <ChevronDownIcon
        aria-hidden
        className={cn("size-3 transition-transform", props.collapsed && "-rotate-90")}
      />
      {standing ? (
        <span
          aria-hidden
          className={cn("size-1.5 rounded-full", standing === "working" ? "bg-info" : "bg-warning")}
        />
      ) : null}
      {props.collapsed ? <span className="tabular-nums">{props.count}</span> : null}
    </Button>
  );
}
