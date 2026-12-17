import * as DateTime from "effect/DateTime";
import type {
  OfficeDepartment,
  OrchestrationV2AppThread,
  OrchestrationV2ThreadShell,
} from "@t3tools/contracts";
import { officeIdentityOf, resolveOfficeSeat } from "@t3tools/shared/officeIdentity";

type Thread = OrchestrationV2AppThread;
type Shell = OrchestrationV2ThreadShell;
type Change = { thread: Thread; problem?: never } | { problem: string; thread?: never };

export const hasOfficeObligation = (thread: Shell) =>
  thread.activeRunId != null ||
  thread.activityRunStatus != null ||
  thread.status === "waiting" ||
  thread.status === "queued" ||
  thread.status === "running" ||
  thread.status === "starting" ||
  thread.status === "preparing" ||
  thread.pendingRuntimeRequest != null ||
  thread.hasActionableProposedPlan ||
  !!thread.pendingGuestMessageCount ||
  !!thread.pendingBackgroundTasks?.length ||
  !!thread.runningSubagentCount ||
  !!thread.blockedOnThreadWait ||
  thread.limitRecovery != null ||
  thread.snoozedUntil != null ||
  (thread.officeReport != null &&
    thread.officeReport.needsUser.length > 0 &&
    (thread.latestUserAuthoredMessageAt == null ||
      !DateTime.isGreaterThan(thread.latestUserAuthoredMessageAt, thread.officeReport.at)));

/** Decide against the live roster, including quiet seats and workers with a missing link.
 * The caller commits both seat and nesting in the same event while holding the roster lock.
 */
export function officeChange(
  before: Thread | null,
  next: Thread,
  action: string,
  departments: readonly OfficeDepartment[],
  roster: readonly Shell[],
  release = false,
): Change {
  const prior = before && resolveOfficeSeat(before, departments);
  const seat = resolveOfficeSeat(next, departments);
  const permanent = prior != null && prior.role !== "worker";
  const ending =
    action === "thread.archive" || action === "thread.delete" || action === "thread.settle";
  const live = roster.filter((t) => t.archivedAt === null && t.deletedAt === null);
  const current = live.find((t) => t.id === next.id);
  const others = live.filter((t) => t.id !== next.id);
  const same = prior?.role === seat?.role && prior?.department?.id === seat?.department?.id;
  if (permanent && action === "thread.snooze")
    return { problem: "A director stays available. Pause the task instead." };
  if (permanent && (ending || !same)) {
    if (action !== "thread.office.set" || !release || next.office !== null)
      return {
        problem:
          "A director or lead keeps their seat after a task. Use the existing seat for a handover.",
      };
    if (
      !current ||
      hasOfficeObligation(current) ||
      others.some((t) => {
        const member = resolveOfficeSeat(t, departments);
        return (
          t.nestedUnderThreadId === next.id ||
          (prior.role === "lead"
            ? member?.role === "director"
            : member?.role === "worker" &&
              (!member.department || member.department.id === prior.department?.id))
        );
      })
    )
      return { problem: "This seat still has a team, open work or pending decisions." };
  }
  if (ending || seat === null) {
    if (prior && before?.archivedAt == null && (!current || hasOfficeObligation(current)))
      return { problem: "Resolve outstanding work or decisions before closing this seat." };
    return { thread: prior && seat === null ? { ...next, nestedUnderThreadId: null } : next };
  }
  if (next.archivedAt != null) return { problem: "Restore the thread before changing its seat." };
  if (seat.role !== "lead" && !seat.department)
    return { problem: "Select an existing office department." };
  const members = others.map((t) => ({ t, role: resolveOfficeSeat(t, departments) }));
  const department = seat.department?.id;
  const peers = members.filter(
    ({ role }) => role?.role === seat.role && role.department?.id === department,
  );
  const identity = officeIdentityOf(next.title, seat);
  const holder =
    seat.role === "worker"
      ? peers.find(({ t, role }) => {
          const other = officeIdentityOf(t.title, role);
          return (
            identity?.kind === "agent" &&
            identity.number != null &&
            other?.kind === "agent" &&
            other.name === identity.name &&
            other.number === identity.number
          );
        })
      : peers[0];
  if (holder) return { problem: `That seat is occupied. Continue in ${holder.t.id}.` };
  const parents = members.filter(({ role }) =>
    seat.role === "director"
      ? role?.role === "lead"
      : seat.role === "worker" && role?.role === "director" && role.department?.id === department,
  );
  if (parents.length > 1 || (seat.role === "worker" && parents.length !== 1))
    return { problem: "A worker needs one active director of the same department." };
  const parent = parents[0]?.t.id ?? null;
  if (parent === next.id) return { problem: "A seat cannot report to itself." };
  if (action === "thread.nest.set" && (next.nestedUnderThreadId ?? null) !== parent)
    return { problem: "Change the office seat to move a team member. Keep its assigned superior." };
  return { thread: { ...next, nestedUnderThreadId: parent } };
}
