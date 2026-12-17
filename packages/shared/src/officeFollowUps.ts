import type { OfficeDepartment, OrchestrationV2ThreadShell } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { isPullRequestWatchTask } from "./orchestrationV2PendingBackgroundWork.ts";
import { officeRoster } from "./officeIdentity.ts";

// Status only. No queue, wake-up, replay, or background sweep.
const STOPPED_FOR_MS = 30 * 60_000;
const millis = (at: DateTime.Utc | null | undefined) =>
  at == null ? 0 : DateTime.toEpochMillis(at);

type Shell = OrchestrationV2ThreadShell;

export const officeWatching = (thread: Shell) =>
  thread.pullRequests?.some(
    (link) => link.source !== "stack-dismissed" && link.watch !== undefined,
  ) === true || thread.pendingBackgroundTasks?.some(isPullRequestWatchTask) === true;

export const officeOpenWork = (thread: Shell) =>
  thread.goal?.status === "active" ||
  thread.pullRequests?.some(
    (link) => link.source !== "stack-dismissed" && link.snapshot?.state === "open",
  ) === true;

export const officePaused = (thread: Shell) =>
  thread.goal != null && thread.goal.status !== "active" && thread.goal.status !== "complete";

export const officeNeedsDecision = (thread: Shell) =>
  !!thread.officeReport?.needsUser.length &&
  millis(thread.latestUserAuthoredMessageAt) <= millis(thread.officeReport.at);

const atRest = (thread: OrchestrationV2ThreadShell, nowMs: number) =>
  !officeWatching(thread) &&
  !officePaused(thread) &&
  thread.deletedAt === null &&
  thread.archivedAt === null &&
  thread.settledOverride !== "settled" &&
  thread.settledAt === null &&
  thread.activeRunId === null &&
  thread.activityRunStatus == null &&
  thread.pendingRuntimeRequest === null &&
  !thread.latestRunStopRequested &&
  !thread.blockedOnThreadWait &&
  !thread.hasActionableProposedPlan &&
  !thread.pendingGuestMessageCount &&
  thread.limitRecovery == null &&
  (thread.pendingBackgroundTasks ?? []).length === 0 &&
  (thread.runningSubagentCount ?? 0) === 0 &&
  millis(thread.snoozedUntil) <= nowMs &&
  !officeNeedsDecision(thread);

/** A review cannot interrupt another decision, advance a paused goal or stop a watch. */
export const officeCanReceiveReview = (thread: Shell) =>
  (thread.status === "idle" || thread.status === "completed" || thread.status === "failed") &&
  thread.snoozedUntil == null &&
  thread.settledOverride !== "settled" &&
  thread.limitRecovery == null &&
  thread.activeRunId == null &&
  thread.activityRunStatus == null &&
  !thread.pendingRuntimeRequest &&
  !thread.hasActionableProposedPlan &&
  !thread.pendingGuestMessageCount &&
  !thread.blockedOnThreadWait &&
  !thread.runningSubagentCount &&
  !thread.latestRunStopRequested &&
  !officeWatching(thread) &&
  !officePaused(thread) &&
  !officeNeedsDecision(thread);

/** Only live, foreground work started in this process. A recovery timestamp alone
 * must never turn a historical result into an assignment. */
export const officeReviewable = (thread: Shell, startedAtMs: number) => {
  const stoppedAt = millis(thread.latestRunCompletedAt);
  return (
    (thread.status === "failed" || thread.status === "completed") &&
    thread.latestRunId !== null &&
    // Recovery can fail an older run after the server is back, even with continuation off.
    millis(thread.latestRunRequestedAt) > startedAtMs &&
    millis(thread.latestRunStartedAt) >= millis(thread.latestRunRequestedAt) &&
    stoppedAt >= millis(thread.latestRunStartedAt) &&
    !thread.latestRunBackgroundWake &&
    !thread.latestRunQuiet &&
    thread.lastErrorClass !== "usage_limit" &&
    thread.lastErrorClass !== "permission_error" &&
    millis(thread.latestUserMessageAt) <= stoppedAt &&
    atRest(thread, stoppedAt)
  );
};

/** Passive overdue hint. Success needs a concrete outstanding deliverable. */
export const officeReviewAt = (thread: Shell, startedAtMs: number) =>
  officeReviewable(thread, startedAtMs) &&
  (thread.status === "completed"
    ? officeOpenWork(thread)
    : millis(thread.officeReport?.at) < millis(thread.latestRunRequestedAt))
    ? millis(thread.latestRunCompletedAt) + STOPPED_FOR_MS
    : null;

/** Who to tell about the workers it left stopped. One entry per director that is free to act. */
export function officeFollowUps(
  threads: ReadonlyArray<OrchestrationV2ThreadShell>,
  departments: ReadonlyArray<OfficeDepartment>,
  nowMs: number,
  startedAtMs: number,
) {
  return officeRoster(threads, departments).rooms.flatMap(({ directors, workers }) => {
    const [director] = directors;
    if (
      director === undefined ||
      (director.status !== "completed" && director.status !== "idle") ||
      !atRest(director, nowMs)
    )
      return [];
    const stopped = workers
      .filter((worker) => {
        const due = officeReviewAt(worker, startedAtMs);
        return due !== null && nowMs >= due;
      })
      .sort(
        (left, right) => millis(right.latestRunCompletedAt) - millis(left.latestRunCompletedAt),
      );
    const [newest] = stopped;
    if (newest === undefined) return [];
    return [{ director, stopped, key: `${director.id}:${newest.latestRunId}` }];
  });
}
