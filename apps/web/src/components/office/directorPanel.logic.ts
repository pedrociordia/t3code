import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { OfficeDepartment, OrchestrationV2ConversationMessage } from "@t3tools/contracts";
import {
  OFFICE_ASSIGNMENT_MIN_LENGTH,
  officeAssignmentText,
  type OfficeIdentity,
  officeRoster,
} from "@t3tools/shared/officeIdentity";

import { officeIdentityOfThread, officeThreads } from "../../lib/office";
import { officeRank, officeStanding, timeOf } from "./officePage.logic";

export interface DirectorPanelMember {
  readonly thread: EnvironmentThreadShell;
  readonly identity: OfficeIdentity;
}

export interface DirectorPanelRow extends DirectorPanelMember {
  readonly text: string | null;
  readonly at: string | null;
}

export interface DirectorPanelData {
  /** Whoever the panel belongs to comes first. */
  readonly members: ReadonlyArray<DirectorPanelMember>;
  readonly asks: ReadonlyArray<DirectorPanelRow & { readonly asks: ReadonlyArray<string> }>;
  readonly doing: ReadonlyArray<DirectorPanelRow>;
  readonly done: ReadonlyArray<DirectorPanelRow>;
  /** How each staffed department is doing. Only the trainer answers for more than one. */
  readonly departments: ReadonlyArray<DirectorPanelDepartment>;
}

export interface DirectorPanelDepartment {
  readonly department: OfficeDepartment;
  readonly director: DirectorPanelMember | null;
  readonly people: number;
  readonly asking: number;
  readonly doing: ReadonlyArray<DirectorPanelRow>;
  readonly done: ReadonlyArray<DirectorPanelRow>;
}

const newestFirst = (left: DirectorPanelRow, right: DirectorPanelRow) =>
  timeOf(right.at) - timeOf(left.at);

const titleOrder = new Intl.Collator(undefined, { numeric: true });
const byTitle = (left: EnvironmentThreadShell, right: EnvironmentThreadShell) =>
  titleOrder.compare(left.title, right.title);
const byRankThenTitle = (left: EnvironmentThreadShell, right: EnvironmentThreadShell) =>
  officeRank(left) - officeRank(right) || byTitle(left, right);

/** The rooms a thread answers for: a director's own, or every one for the trainer. */
function roomsOf(
  thread: EnvironmentThreadShell,
  threads: ReadonlyArray<EnvironmentThreadShell>,
  departments: ReadonlyArray<OfficeDepartment>,
) {
  const { leads, rooms } = officeRoster(officeThreads(threads, thread.environmentId), departments);
  const leading = leads.some(({ id }) => id === thread.id);
  return {
    leading,
    rooms: rooms.flatMap(({ department, directors, workers }) =>
      leading || directors.some(({ id }) => id === thread.id)
        ? [
            {
              department,
              directors,
              people: [...(leading ? directors : []), ...workers.toSorted(byRankThenTitle)],
            },
          ]
        : [],
    ),
  };
}

const roomRank = ({ people }: { readonly people: ReadonlyArray<EnvironmentThreadShell> }) =>
  Math.min(...people.map(officeRank));
const byRoomRank = (left: Parameters<typeof roomRank>[0], right: Parameters<typeof roomRank>[0]) =>
  roomRank(left) - roomRank(right) || 0;

/** What a director's team waits on, does and last finished, from what each one last reported. */
export function directorPanelData(
  thread: EnvironmentThreadShell,
  threads: ReadonlyArray<EnvironmentThreadShell>,
  departments: ReadonlyArray<OfficeDepartment>,
): DirectorPanelData {
  const { leading, rooms } = roomsOf(thread, threads, departments);
  const members = [thread, ...rooms.flatMap(({ people }) => people)].flatMap((member) => {
    const identity = officeIdentityOfThread(member, departments);
    return identity === null ? [] : [{ thread: member, identity }];
  });
  const asks: Array<DirectorPanelData["asks"][number]> = [];
  const doing: DirectorPanelRow[] = [];
  const done: DirectorPanelRow[] = [];
  for (const member of members) {
    const { latestRun, officeAssignment, officeReport } = member.thread;
    const { working, stopped, needsYou, asks: open } = officeStanding(member.thread);
    if (working) {
      const startedAt = latestRun?.startedAt ?? latestRun?.requestedAt ?? null;
      const said = officeReport !== undefined && timeOf(officeReport.at) >= timeOf(startedAt);
      const text = said ? officeReport.text : (officeAssignment ?? null);
      doing.push({ ...member, text, at: startedAt });
      continue;
    }
    if (needsYou) {
      const at = stopped ? (latestRun?.completedAt ?? latestRun?.startedAt) : officeReport?.at;
      asks.push({ ...member, text: officeAssignment ?? null, at: at ?? null, asks: open });
    }
    if (officeReport !== undefined && latestRun?.status === "completed") {
      done.push({ ...member, text: officeReport.text, at: officeReport.at });
    }
  }
  asks.sort(newestFirst);
  doing.sort(newestFirst);
  done.sort(newestFirst);
  return {
    members,
    asks,
    doing,
    done,
    departments: leading
      ? rooms.toSorted(byRoomRank).flatMap(({ department, directors, people }) => {
          if (people.length === 0) return [];
          const ids = new Set(people.map(({ id }) => id));
          const here = (row: DirectorPanelMember) => ids.has(row.thread.id);
          return [
            {
              department,
              director: members.find((member) => member.thread.id === directors[0]?.id) ?? null,
              people: people.length,
              asking: asks.filter(here).length,
              doing: doing.filter(here),
              done: done.filter(here),
            },
          ];
        })
      : [],
  };
}

/** What a member was last asked and last answered, in full. The shell only carries their start. */
export function memberStory(messages: ReadonlyArray<OrchestrationV2ConversationMessage>) {
  const assignment = messages.findLast(
    ({ role, text, creationSource, idleCompaction }) =>
      role === "user" &&
      creationSource !== "server" &&
      idleCompaction === undefined &&
      text.trim().length >= OFFICE_ASSIGNMENT_MIN_LENGTH,
  );
  const report = messages.findLast(
    ({ role, text, streaming }) => role === "assistant" && !streaming && text.trim() !== "",
  );
  return {
    assignment: assignment === undefined ? null : officeAssignmentText(assignment.text),
    report: report?.text ?? null,
  };
}
