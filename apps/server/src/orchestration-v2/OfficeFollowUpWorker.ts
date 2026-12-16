import {
  CommandId,
  MessageId,
  type OfficeDepartment,
  type OrchestrationV2ThreadShell,
  type ThreadId,
} from "@t3tools/contracts";
import { routineSpan } from "@t3tools/shared/observability";
import { officeRoster } from "@t3tools/shared/officeIdentity";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as Scheduler from "../scheduling/Scheduler.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as ThreadManagement from "./ThreadManagementService.ts";

const SWEEP_INTERVAL_MS = 5 * 60_000;
const STOPPED_FOR_MS = 30 * 60_000;
/** A director reads its whole conversation to answer, so stops are gathered into one message. */
const FOLLOW_UP_INTERVAL_MS = 2 * 60 * 60_000;
const LISTED_WORKERS = 12;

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
const leftOpen = (thread: OrchestrationV2ThreadShell, nowMs: number, startedAtMs: number) => {
  const stoppedAt = millis(thread.latestRunCompletedAt);
  return (
    thread.status === "failed" &&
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
    nowMs - stoppedAt >= STOPPED_FOR_MS &&
    atRest(thread, nowMs)
  );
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
      .filter((worker) => leftOpen(worker, nowMs, startedAtMs))
      .toSorted(
        (left, right) => millis(right.latestRunCompletedAt) - millis(left.latestRunCompletedAt),
      );
    const [newest] = stopped;
    if (newest === undefined) return [];
    return [{ director, stopped, key: `${director.id}:${newest.latestRunId}` }];
  });
}

const followUpText = (stopped: ReadonlyArray<OrchestrationV2ThreadShell>) => {
  const listed = stopped
    .slice(0, LISTED_WORKERS)
    .map((worker) => `- ${worker.title} (${worker.id})`);
  const rest = stopped.length - listed.length;
  return [
    "These workers of yours stopped and are still open:",
    ...listed,
    ...(rest === 0 ? [] : [`- and ${rest} more in t3_office_read`]),
    "Check the last message of each with t3_thread_read. Leave completed work and anything waiting on the user or a third party alone. Report what is needed. Only send unfinished, actionable work back with t3_thread_send, after checking for a newer attempt or a pending action.",
  ].join("\n");
};

export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const scheduler = yield* Scheduler.Scheduler;
    const settings = yield* ServerSettings.ServerSettingsService;
    const threads = yield* ThreadManagement.ThreadManagementService;
    const told = new Map<ThreadId, { readonly key: string; readonly atMs: number }>();
    const startedAtMs = DateTime.toEpochMillis(yield* DateTime.now);
    let sweptAtMs = 0;
    const sweep = Effect.fn("OfficeFollowUpWorker.sweep", { attributes: routineSpan })(
      function* () {
        const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
        if (nowMs - sweptAtMs < SWEEP_INTERVAL_MS) return;
        sweptAtMs = nowMs;
        const { office } = yield* settings.getSettings;
        const snapshot = yield* threads.getShellSnapshot({ location: "active" });
        for (const { director, stopped, key } of officeFollowUps(
          snapshot.threads,
          office.departments,
          nowMs,
          startedAtMs,
        )) {
          const last = told.get(director.id);
          if (last !== undefined && (last.key === key || nowMs - last.atMs < FOLLOW_UP_INTERVAL_MS))
            continue;
          told.set(director.id, { key, atMs: nowMs });
          yield* threads
            .dispatch({
              type: "message.dispatch",
              commandId: CommandId.make(`server:office-follow-up:${key}`),
              threadId: director.id,
              messageId: MessageId.make(`message:office-follow-up:${key}`),
              text: followUpText(stopped),
              notification: {
                source: { kind: "system" },
                outcome: "unknown",
                summary: `Office threads left open: ${stopped.length}`,
              },
              attachments: [],
              dispatchMode: { type: "queue_after_active" },
              createdBy: "agent",
              creationSource: "server",
            })
            .pipe(
              Effect.catchCause((cause) =>
                Effect.logWarning("orchestration-v2.office-follow-up.dispatch-failed", {
                  threadId: director.id,
                  cause,
                }),
              ),
            );
        }
      },
    );
    yield* scheduler.register("office-follow-up", sweep());
  }),
);
