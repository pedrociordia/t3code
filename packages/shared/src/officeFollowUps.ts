import type { OfficeDepartment, OrchestrationV2ThreadShell } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { officeRoster } from "./officeIdentity.ts";

// Status only. No queue, wake-up, replay, or background sweep.
const STOPPED_FOR_MS = 30 * 60_000;
const millis = (at: DateTime.Utc | null | undefined) =>
  at == null ? 0 : DateTime.toEpochMillis(at);

const atRest = (thread: OrchestrationV2ThreadShell, nowMs: number) =>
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
  (!thread.officeReport?.needsUser.length ||
    millis(thread.latestUserAuthoredMessageAt) > millis(thread.officeReport.at));

/** A completed turn may be waiting on someone outside the app. Only follow up on a
 * known failure since startup, never on a previous session or a deliberate stop. */
export const officeReviewAt = (thread: OrchestrationV2ThreadShell, startedAtMs: number) => {
  const stoppedAt = millis(thread.latestRunCompletedAt);
  return thread.status === "failed" &&
    thread.latestRunId !== null &&
    // Recovery can fail an older run after the server is back, even with continuation off.
    millis(thread.latestRunRequestedAt) > startedAtMs &&
    millis(thread.latestRunStartedAt) >= millis(thread.latestRunRequestedAt) &&
    stoppedAt >= millis(thread.latestRunStartedAt) &&
    !thread.latestRunBackgroundWake &&
    !thread.latestRunQuiet &&
    thread.lastErrorClass !== "usage_limit" &&
    thread.lastErrorClass !== "permission_error" &&
    millis(thread.officeReport?.at) < millis(thread.latestRunRequestedAt) &&
    millis(thread.latestUserMessageAt) <= stoppedAt &&
    atRest(thread, stoppedAt)
    ? stoppedAt + STOPPED_FOR_MS
    : null;
};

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
