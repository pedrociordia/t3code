import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  hasNestedThreads,
  nestThreadList,
  type ThreadNestRow,
} from "@t3tools/client-runtime/state/thread-nesting";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { ChevronDownIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { Button } from "../ui/button";

const COLLAPSED_NESTS_KEY = "t3code:sidebar:collapsed-nests";
const CollapsedNestKeys = Schema.Array(Schema.String);
const MAX_COLLAPSED_NESTS = 200;
const NO_COLLAPSED_NESTS: ReadonlyArray<string> = [];

/** The per-device set of threads whose nested threads the user closed. */
export function useCollapsedNests() {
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
  onToggle: (threadKey: string) => void;
}) {
  const gt = useGT();
  return (
    <Button
      size={props.collapsed ? "micro" : "icon-micro"}
      variant="ghost-muted"
      aria-expanded={!props.collapsed}
      aria-label={props.collapsed ? gt`Show nested threads` : gt`Hide nested threads`}
      className="-ms-1 shrink-0"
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
      {props.collapsed ? <span className="tabular-nums">{props.count}</span> : null}
    </Button>
  );
}
