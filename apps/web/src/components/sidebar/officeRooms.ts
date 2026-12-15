import type { ProjectIconColor } from "@t3tools/contracts";
import type { OfficeIdentity } from "@t3tools/shared/officeIdentity";

import { officeTint } from "./OfficeAvatar";

export type OfficeRoomEdge = "only" | "first" | "middle" | "last";
export interface OfficeRoomRow {
  readonly tint: ProjectIconColor;
  readonly edge: OfficeRoomEdge;
  /** Levels below the director, whose row starts the room. */
  readonly depth: number;
}

/**
 * The department room each listed row draws in: a director and the rows under it, at any depth.
 * `rows` are the drawn rows of one list, in order.
 */
export function officeRoomRows(
  rows: ReadonlyArray<{
    readonly key: string;
    readonly depth: number;
    readonly identity: OfficeIdentity | null;
  }>,
): ReadonlyMap<string, OfficeRoomRow> {
  const rooms: Array<{ tint: ProjectIconColor; depth: number; members: (typeof rows)[number][] }> =
    [];
  let room: (typeof rooms)[number] | undefined;
  for (const row of rows) {
    if (row.identity?.kind === "director") {
      room = { tint: officeTint(row.identity), depth: row.depth, members: [] };
      rooms.push(room);
    } else if (room && row.depth <= room.depth) {
      room = undefined;
    }
    room?.members.push(row);
  }
  return new Map(
    rooms.flatMap(({ tint, depth, members }) =>
      members.map(({ key, depth: rowDepth }, index) => {
        const first = index === 0;
        const last = index === members.length - 1;
        const edge = first ? (last ? "only" : "first") : last ? "last" : "middle";
        return [key, { tint, edge, depth: rowDepth - depth }] as const;
      }),
    ),
  );
}
