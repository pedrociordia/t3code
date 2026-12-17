import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  hasNestedThreads,
  nestThreadList,
  type ThreadNestRow,
} from "@t3tools/client-runtime/state/thread-nesting";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { ChevronDownIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "~/lib/utils";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useStableCallback } from "../../hooks/useStableCallback";
import { Button } from "../ui/button";
import type { OfficeTeamStanding } from "./officeRooms";

const COLLAPSED_NESTS_KEY = "t3code:sidebar:collapsed-nests";
const CollapsedNestKeys = Schema.Array(Schema.String);
const MAX_COLLAPSED_NESTS = 200;
const NO_COLLAPSED_NESTS: ReadonlyArray<string> = [];

/** The per-device set of threads whose nested threads the user closed. */
function useCollapsedNests() {
  const [stored, setStored] = useLocalStorage(
    COLLAPSED_NESTS_KEY,
    NO_COLLAPSED_NESTS,
    CollapsedNestKeys,
  );
  const toggleNest = (threadKey: string) => {
    setStored((keys) =>
      keys.includes(threadKey)
        ? keys.filter((key) => key !== threadKey)
        : [...keys, threadKey].slice(-MAX_COLLAPSED_NESTS),
    );
  };
  return { collapsedKeys: new Set(stored), toggleNest };
}

/** A department stays open across chat changes within its room. Other nests keep their saved state. */
export function useSidebarFolds(directorKeys: ReadonlySet<string>, leadKeys: ReadonlySet<string>) {
  const { collapsedKeys, toggleNest } = useCollapsedNests();
  const [openDirectorKey, setOpenDirectorKey] = useState<string | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to clicks outside the sidebar while a department is open
  useEffect(() => {
    if (openDirectorKey === null) return;
    // Wait for the click: folding on pointerdown can move the intended target before pointerup.
    // A drop opens its destination before the browser clicks the rows' common ancestor.
    let pressed: EventTarget | null = null;
    // A keyboard-focused label can wrap. Keep its height until pointerup has hit its target.
    let heldRow: Element | null = null;
    const release = () => {
      heldRow?.removeAttribute("data-hold-title");
      heldRow = null;
    };
    const rememberPress = (event: PointerEvent) => {
      release();
      pressed = event.target;
      const active = document.activeElement;
      if (active?.matches("[data-sidebar-row]:focus-visible")) {
        heldRow = active;
        heldRow.setAttribute("data-hold-title", "");
      }
    };
    const closeOutside = (event: MouseEvent) => {
      if (event.detail > 0 && event.target !== pressed) return;
      const room =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>("[data-office-director]")
          : null;
      if (room?.dataset.officeDirector !== openDirectorKey) setOpenDirectorKey(null);
    };
    document.addEventListener("pointerdown", rememberPress, true);
    document.addEventListener("pointerup", release, true);
    document.addEventListener("pointercancel", release, true);
    document.addEventListener("click", closeOutside, true);
    return () => {
      release();
      document.removeEventListener("pointerdown", rememberPress, true);
      document.removeEventListener("pointerup", release, true);
      document.removeEventListener("pointercancel", release, true);
      document.removeEventListener("click", closeOutside, true);
    };
  }, [openDirectorKey]);
  return {
    collapsedKeys: new Set([
      ...[...collapsedKeys].filter((key) => !directorKeys.has(key) && !leadKeys.has(key)),
      ...[...directorKeys].filter((key) => key !== openDirectorKey),
    ]),
    // Stable: every row takes it.
    toggleNest: useStableCallback((threadKey: string) => {
      if (directorKeys.has(threadKey))
        setOpenDirectorKey((open) => (open === threadKey ? null : threadKey));
      else if (!leadKeys.has(threadKey)) toggleNest(threadKey);
    }),
    toggleDepartment: (threadKey: string) => {
      if (directorKeys.has(threadKey))
        setOpenDirectorKey((open) => (open === threadKey ? null : threadKey));
      else if (leadKeys.has(threadKey)) setOpenDirectorKey(null);
    },
    openDepartment: (threadKey: string) => {
      if (directorKeys.has(threadKey)) setOpenDirectorKey(threadKey);
      else if (leadKeys.has(threadKey)) setOpenDirectorKey(null);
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
