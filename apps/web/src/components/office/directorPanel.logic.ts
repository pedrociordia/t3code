import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { OfficeDepartment } from "@t3tools/contracts";
import { type OfficeIdentity, officeRoster } from "@t3tools/shared/officeIdentity";

import { officeIdentityOfThread, officeThreads } from "../../lib/office";
import { officeStanding, timeOf } from "./officePage.logic";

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
}

const newestFirst = (left: DirectorPanelRow, right: DirectorPanelRow) =>
  timeOf(right.at) - timeOf(left.at);

const titleOrder = new Intl.Collator(undefined, { numeric: true });
const byTitle = (left: EnvironmentThreadShell, right: EnvironmentThreadShell) =>
  titleOrder.compare(left.title, right.title);

/** A director answers for their department, and the trainer for the whole office. */
function teamOf(
  thread: EnvironmentThreadShell,
  threads: ReadonlyArray<EnvironmentThreadShell>,
  departments: ReadonlyArray<OfficeDepartment>,
): ReadonlyArray<EnvironmentThreadShell> {
  const { leads, rooms } = officeRoster(officeThreads(threads, thread.environmentId), departments);
  if (leads.some(({ id }) => id === thread.id)) {
    return rooms.flatMap(({ directors, workers }) => [...directors, ...workers.toSorted(byTitle)]);
  }
  return (
    rooms
      .find(({ directors }) => directors.some(({ id }) => id === thread.id))
      ?.workers.toSorted(byTitle) ?? []
  );
}

/** What a director's team waits on, does and last finished, from what each one last reported. */
export function directorPanelData(
  thread: EnvironmentThreadShell,
  threads: ReadonlyArray<EnvironmentThreadShell>,
  departments: ReadonlyArray<OfficeDepartment>,
): DirectorPanelData {
  const members = [thread, ...teamOf(thread, threads, departments)].flatMap((member) => {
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
  return {
    members,
    asks: asks.sort(newestFirst),
    doing: doing.sort(newestFirst),
    done: done.sort(newestFirst),
  };
}
