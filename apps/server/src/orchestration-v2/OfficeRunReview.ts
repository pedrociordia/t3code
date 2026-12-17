import type { OfficeDepartment, OrchestrationV2Run, ThreadId, RunId } from "@t3tools/contracts";
import { officeReviewable, officeCanReceiveReview } from "@t3tools/shared/officeFollowUps";
import { resolveOfficeSeat } from "@t3tools/shared/officeIdentity";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import { forkParked } from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ThreadManagement from "./ThreadManagementService.ts";
import { runOutcome } from "./RestartBackgroundNote.ts";
import * as CommandReceiptStore from "./CommandReceiptStore.ts";
import { deliverRunNotice, heldReviewKey } from "./runNotice.ts";

/** Observe only new foreground completions. No roster scan, timer, replay or automatic dispatch
 * to a worker. The caller and this observer share the receipt of a team assignment. */
const reviewOfficeRun = Effect.fn("office.reviewRun")(function* (
  threads: ThreadManagement.ThreadManagementServiceShape,
  run: OrchestrationV2Run,
  departments: readonly OfficeDepartment[],
  since: number,
  expected?: ThreadId,
) {
  if (
    (run.status !== "completed" && run.status !== "failed") ||
    runOutcome(run) !== run.status ||
    DateTime.toEpochMillis(run.requestedAt) <= since ||
    run.delegatedTaskId ||
    run.restartContinuationOfRunId
  )
    return;
  const worker = yield* threads.getThreadShell(run.threadId);
  if (
    !worker ||
    worker.latestRunId !== run.id ||
    !officeReviewable(worker, since) ||
    worker.workflowRun ||
    worker.delegatedFrom
  )
    return;
  const seat = resolveOfficeSeat(worker, departments);
  if (seat?.role !== "worker" || !seat.department) return;
  const { messages } = yield* threads.getThreadRecords(worker.id, ["messages"], {
    messageIds: [run.userMessageId],
  });
  const message = messages[0];
  if (
    !message ||
    message.role !== "user" ||
    message.runId !== run.id ||
    message.scheduledTaskId ||
    message.workflowScript ||
    message.linkedSender ||
    message.idleCompaction ||
    message.delegatedCompletion
  )
    return;
  const human =
    !message.senderThreadId &&
    message.createdBy === "user" &&
    (message.creationSource === "web" || message.creationSource === "mobile") &&
    !message.notification;
  const source = message.notification?.source;
  const checks =
    !message.senderThreadId &&
    message.creationSource === "server" &&
    source?.kind === "monitor" &&
    source.pullRequest !== undefined;
  const assigned =
    message.creationSource === "mcp" &&
    message.createdBy === "agent" &&
    !!message.senderThreadId &&
    message.senderThreadId === worker.nestedUnderThreadId;
  if (!human && !checks && !assigned) return;
  let director = worker.nestedUnderThreadId
    ? yield* threads.getThreadShell(worker.nestedUnderThreadId)
    : null;
  const supervisor = director && resolveOfficeSeat(director, departments);
  if (
    !director ||
    director.archivedAt !== null ||
    director.deletedAt !== null ||
    supervisor?.role !== "director" ||
    supervisor.department?.id !== seat.department.id
  ) {
    // A legacy missing link can be resolved only by a unique active seat in this department.
    const live = yield* threads.getShellSnapshot({ location: "active" });
    const owners = live.threads.filter((t) => {
      if (t.deletedAt !== null || t.archivedAt !== null) return false;
      const owner = resolveOfficeSeat(t, departments);
      return owner?.role === "director" && owner.department?.id === seat.department?.id;
    });
    if (owners.length !== 1) return;
    director = owners[0]!;
  }
  if (
    !director ||
    (expected && director.id !== expected) ||
    (assigned && director.id !== message.senderThreadId)
  )
    return;
  if (!officeCanReceiveReview(director)) return director.id;
  yield* deliverRunNotice(
    threads,
    { callerId: director.id, threadId: worker.id, answersFor: true },
    run,
  );
});

export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const o = yield* Orchestrator.OrchestratorV2;
    const threads = yield* ThreadManagement.ThreadManagementService;
    const receipts = yield* CommandReceiptStore.CommandReceiptStoreV2;
    const settings = yield* ServerSettings.ServerSettingsService;
    const since = DateTime.toEpochMillis(yield* DateTime.now);
    // Only ids observed during this process. A change to that director can release
    // a review. Re-read the run, team and pauses before sending anything.
    const held = new Map<ThreadId, Map<ThreadId, RunId>>();
    yield* forkParked(
      Stream.runForEach(o.streamDomainEvents, (event) =>
        Effect.gen(function* () {
          const finished =
            event.type === "run.updated" &&
            (event.payload.status === "completed" || event.payload.status === "failed");
          const waiting = held.get(event.threadId);
          if (
            !finished &&
            (!waiting ||
              !(
                event.type.startsWith("thread.") ||
                event.type === "runtime-request.updated" ||
                event.type === "run.updated"
              ))
          )
            return;
          const { office } = yield* settings.getSettings;
          if (waiting) {
            const director = yield* threads.getThreadShell(event.threadId);
            if (!director || director.archivedAt !== null || director.deletedAt !== null)
              held.delete(event.threadId);
            else if (officeCanReceiveReview(director)) {
              for (const [threadId, runId] of waiting) {
                const worker = yield* threads.getThreadShell(threadId);
                if (
                  worker?.latestRunId === runId &&
                  worker.archivedAt === null &&
                  worker.deletedAt === null
                ) {
                  const { runs } = yield* threads.getThreadRecords(threadId, ["runs"], {
                    runIds: [runId],
                  });
                  if (
                    runs[0] &&
                    (yield* reviewOfficeRun(
                      threads,
                      runs[0],
                      office.departments,
                      since,
                      event.threadId,
                    ))
                  )
                    break;
                }
                waiting.delete(threadId);
              }
              if (!waiting.size) held.delete(event.threadId);
            }
          }
          if (!finished || event.type !== "run.updated") return;
          const directorId = yield* reviewOfficeRun(
            threads,
            event.payload,
            office.departments,
            since,
          );
          if (directorId) {
            // This is the receipt for taking responsibility for a deferred review,
            // not the receipt of the later message. No queued run or restart effect.
            yield* receipts.insertIfAbsent({
              commandId: heldReviewKey(directorId, event.threadId, event.payload.id),
              threadId: event.threadId,
              commandType: "office.review.held",
              acceptedAt: yield* DateTime.now,
              resultSequence: yield* o.getThreadEventSequence(event.threadId),
              status: "accepted",
              error: null,
            });
            const pending = held.get(directorId) ?? new Map<ThreadId, RunId>();
            pending.set(event.threadId, event.payload.id);
            held.set(directorId, pending);
          }
        }).pipe(
          Effect.catchCause(() =>
            Effect.logWarning("Could not check the finished office run", {
              threadId: event.threadId,
            }),
          ),
        ),
      ),
    );
  }),
);
