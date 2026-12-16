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

const FOLD_AFTER_IDLE_SECONDS = 5;

const isDepartmentInUse = (directorKey: string) =>
  document.querySelector(
    `[data-office-director=${JSON.stringify(directorKey)}]:is(:hover, :has(:focus-visible))`,
  ) !== null;

/**
 * Keeps every department closed but the one the user opened, which closes again a few seconds
 * after the pointer and the keyboard leave it. Other nests stay the way the user left them.
 */
export function useSidebarFolds(directorKeys: ReadonlySet<string>) {
  const { collapsedKeys, toggleNest } = useCollapsedNests();
  const [openDirectorKey, setOpenDirectorKey] = useState<string | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a timer reads hover and focus, which only the DOM knows.
  useEffect(() => {
    if (openDirectorKey === null) return;
    let idleSeconds = 0;
    const timer = setInterval(() => {
      idleSeconds = isDepartmentInUse(openDirectorKey) ? 0 : idleSeconds + 1;
      if (idleSeconds >= FOLD_AFTER_IDLE_SECONDS) setOpenDirectorKey(null);
    }, 1_000);
    return () => clearInterval(timer);
  }, [openDirectorKey]);
  return {
    collapsedKeys: new Set([
      ...[...collapsedKeys].filter((key) => !directorKeys.has(key)),
      ...[...directorKeys].filter((key) => key !== openDirectorKey),
    ]),
    // Stable: every row takes it.
    toggleNest: useStableCallback((threadKey: string) => {
      if (directorKeys.has(threadKey))
        setOpenDirectorKey((open) => (open === threadKey ? null : threadKey));
      else toggleNest(threadKey);
    }),
    openDepartment: (threadKey: string) => {
      if (directorKeys.has(threadKey)) setOpenDirectorKey(threadKey);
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
