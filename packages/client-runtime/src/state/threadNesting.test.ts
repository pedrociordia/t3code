import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { nestThreadList } from "./threadNesting.ts";

const env = EnvironmentId.make("env-a");
const key = (id: string) => `${env}:${id}`;

function thread(id: string, parent: string | null, minute: number) {
  return {
    environmentId: env,
    id: ThreadId.make(id),
    createdAt: `2026-12-01T00:${String(minute).padStart(2, "0")}:00.000Z`,
    nestedUnderThreadId: parent === null ? null : ThreadId.make(parent),
  };
}

const outline = (rows: ReturnType<typeof nestThreadList>) =>
  rows.map((row) => `${"-".repeat(row.depth)}${row.thread.id}`);

describe("nestThreadList", () => {
  it("lists children under their parent at any depth, roots in input order, siblings by creation", () => {
    const rows = nestThreadList([
      thread("other", null, 9),
      thread("kid-late", "director", 8),
      thread("ash", null, 0),
      thread("director", "ash", 1),
      thread("kid-early", "director", 2),
      thread("orphan", "missing", 3),
    ]);
    expect(outline(rows)).toEqual([
      "other",
      "ash",
      "-director",
      "--kid-early",
      "--kid-late",
      "orphan",
    ]);
    expect(rows.find((row) => row.thread.id === "ash")?.descendantCount).toBe(3);
  });

  it("lists siblings by the lowest rank in their tree, then by creation", () => {
    const rank: Record<string, number> = { "busy-kid": 0, waiting: 1 };
    const rows = nestThreadList(
      [
        thread("ash", null, 0),
        thread("idle", "ash", 1),
        thread("waiting", "ash", 2),
        thread("director", "ash", 3),
        thread("idle-kid", "director", 4),
        thread("busy-kid", "director", 5),
      ],
      { rankOf: ({ id }) => rank[id] ?? 2 },
    );
    expect(outline(rows)).toEqual([
      "ash",
      "-director",
      "--busy-kid",
      "--idle-kid",
      "-waiting",
      "-idle",
    ]);
  });

  it("hides the rows under a closed thread but keeps the open thread visible", () => {
    const rows = nestThreadList(
      [thread("ash", null, 0), thread("director", "ash", 1), thread("kid", "director", 2)],
      { collapsedKeys: new Set([key("ash")]), visibleKey: key("kid") },
    );
    expect(rows.map((row) => [row.thread.id, row.collapsed, row.hidden])).toEqual([
      ["ash", true, false],
      ["director", false, true],
      ["kid", false, false],
    ]);
  });

  it("keeps a grouped thread with its group instead of under a parent outside it", () => {
    const grouped = { ...thread("kid", "ash", 1), group: { id: "g", title: "G" } };
    const rows = nestThreadList([thread("ash", null, 0), thread("other", null, 2), grouped]);
    expect(outline(rows)).toEqual(["ash", "other", "kid"]);
  });

  it("still lists every thread in a nesting cycle", () => {
    const rows = nestThreadList([thread("a", "b", 0), thread("b", "a", 1), thread("c", "c", 2)]);
    expect(outline(rows).toSorted()).toEqual(["-b", "a", "c"]);
  });
});
