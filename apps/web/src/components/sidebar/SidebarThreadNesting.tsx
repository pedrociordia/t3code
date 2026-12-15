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

/**
 * The tree rows of threads listed under another thread, by thread key, and the per-device
 * collapse state. Each list nests on its own, so a thread whose parent lists elsewhere is a root.
 */
export function useSidebarNesting(input: {
  readonly lists: ReadonlyArray<readonly EnvironmentThreadShell[]>;
  readonly routeKey: string | null;
}) {
  const [stored, setStored] = useLocalStorage(
    COLLAPSED_NESTS_KEY,
    NO_COLLAPSED_NESTS,
    CollapsedNestKeys,
  );
  const collapsedKeys = new Set(stored);
  const nestRows = new Map<string, ThreadNestRow<EnvironmentThreadShell>>();
  for (const list of input.lists) {
    if (!hasNestedThreads(list)) continue;
    for (const row of nestThreadList(list, { collapsedKeys, visibleKey: input.routeKey })) {
      if (row.depth > 0 || row.descendantCount > 0) nestRows.set(row.key, row);
    }
  }
  const toggleNest = (threadKey: string) => {
    setStored((keys) =>
      keys.includes(threadKey)
        ? keys.filter((key) => key !== threadKey)
        : [...keys, threadKey].slice(-MAX_COLLAPSED_NESTS),
    );
  };
  return { nestRows, toggleNest };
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
