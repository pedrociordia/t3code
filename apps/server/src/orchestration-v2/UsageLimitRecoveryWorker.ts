import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import type { OrchestrationV2DomainEvent, RunId } from "@t3tools/contracts";
import * as DueHint from "../scheduling/DueHint.ts";
import * as Scheduler from "../scheduling/Scheduler.ts";
import { forkParked } from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as AccountRotation from "./AccountRotation.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ThreadManagement from "./ThreadManagementService.ts";
import { routineSpan } from "@t3tools/shared/observability";
import { isUsageLimitWait, limitRecoveryCommand } from "./usageLimitRecovery.ts";

// Events that can make a thread a candidate or change its command; streaming items cannot.
const affectsLimitRecovery = (event: OrchestrationV2DomainEvent) =>
  event.type.startsWith("thread.") ||
  event.type === "run.created" ||
  event.type === "run.updated" ||
  event.type === "runtime-request.updated" ||
  event.type.startsWith("provider-session.") ||
  (event.type === "turn-item.updated" && event.payload.type === "error");

/** The run an event may show stopped by its account's usage limit. */
const limitedRunId = (event: OrchestrationV2DomainEvent): RunId | null => {
  if (event.type === "run.updated" && event.payload.status === "failed") return event.payload.id;
  return event.type === "turn-item.updated" && isUsageLimitWait(event.payload)
    ? event.payload.runId
    : null;
};

const rotateLimitedRuns = Effect.gen(function* () {
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const settings = yield* ServerSettings.ServerSettingsService;
  yield* forkParked(
    Stream.runForEach(orchestrator.streamDomainEvents, (event) =>
      Effect.gen(function* () {
        const runId = limitedRunId(event);
        if (runId === null || !(yield* settings.getSettings).accountRotation.enabled) return;
        yield* orchestrator.continueOnNextAccount({ threadId: event.threadId, runId });
      }).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("orchestration-v2.account-rotation.continue-failed", {
            threadId: event.threadId,
            cause,
          }),
        ),
      ),
    ),
  );
});

const USAGE_REFRESH_INTERVAL_MS = 60_000;

/** Moves running turns off an account once it reaches the rotation threshold. */
const makeThresholdSweep = Effect.gen(function* () {
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const settings = yield* ServerSettings.ServerSettingsService;
  const rotation = yield* AccountRotation.AccountRotation;
  let refreshedAtMs = 0;
  return Effect.fn("UsageLimitRecoveryWorker.thresholdSweep", { attributes: routineSpan })(
    function* () {
      const { accountRotation } = yield* settings.getSettings;
      if (!accountRotation.enabled) return;
      const runs = (yield* projections.listRunningRuns()).filter((run) =>
        accountRotation.instanceIds.includes(run.modelSelection.instanceId),
      );
      if (runs.length === 0) return;
      const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
      // Spend outside this server moves every listed account, so a next account is read too.
      if (nowMs - refreshedAtMs >= USAGE_REFRESH_INTERVAL_MS) {
        refreshedAtMs = nowMs;
        yield* Effect.forEach(accountRotation.instanceIds, rotation.refreshUsage, {
          discard: true,
        });
      }
      for (const run of runs) {
        const selection = yield* rotation.selectionForTurn({
          selection: run.modelSelection,
          projectId: run.projectId,
          busy: "running",
        });
        if (selection.instanceId === run.modelSelection.instanceId) continue;
        yield* orchestrator
          .continueOnNextAccount({ threadId: run.threadId, runId: run.runId, atThreshold: true })
          .pipe(
            Effect.catchCause((cause) =>
              Effect.logWarning("orchestration-v2.account-rotation.continue-failed", {
                threadId: run.threadId,
                cause,
              }),
            ),
          );
      }
    },
  );
});

const makeSweep = Effect.gen(function* () {
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const settings = yield* ServerSettings.ServerSettingsService;
  const due = DueHint.make();
  yield* forkParked(
    Stream.runForEach(orchestrator.streamDomainEvents, (event) =>
      affectsLimitRecovery(event) ? due.invalidate : Effect.void,
    ),
  );
  yield* forkParked(Stream.runForEach(settings.streamChanges, () => due.invalidate));
  return Effect.fn("UsageLimitRecoveryWorker.sweep", { attributes: routineSpan })(function* () {
    const now = yield* DateTime.now;
    const nowMs = DateTime.toEpochMillis(now);
    if (yield* due.isIdle(nowMs)) return;
    const readVersion = yield* due.version;
    const preferences = yield* settings.getSettings;
    const candidates = yield* projections.getLimitRecoveryCandidates({
      now,
      autoResume: preferences.autoResumeLimitedThreads,
      snooze: preferences.snoozeLimitedThreads,
    });
    let acted = false;
    for (const thread of candidates) {
      const command = limitRecoveryCommand(
        thread,
        preferences.autoResumeLimitedThreads,
        nowMs,
        preferences.snoozeLimitedThreads,
      );
      if (command === null) continue;
      acted = true;
      yield* Effect.gen(function* () {
        if (command.type === "thread.metadata.update" && command.limitRecovery != null) {
          yield* orchestrator.autoArmLimitRecovery({
            commandId: command.commandId,
            threadId: command.threadId,
            limitRecovery: command.limitRecovery,
          });
        } else {
          yield* threads.dispatch(command);
        }
      }).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("orchestration-v2.limit-recovery.dispatch-failed", {
            threadId: thread.id,
            cause,
          }),
        ),
      );
    }
    // A sweep that acted, or failed to, re-checks on the next tick.
    if (acted) return;
    const wakeAt = yield* projections.getLimitRecoveryWakeAt(now);
    yield* due.record(readVersion, wakeAt ?? Infinity, nowMs);
  });
});

export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const sweep = yield* makeSweep;
    yield* rotateLimitedRuns;
    const scheduler = yield* Scheduler.Scheduler;
    yield* scheduler.register("usage-limit-recovery", sweep());
    const thresholdSweep = yield* makeThresholdSweep;
    yield* scheduler.register("account-rotation-threshold", thresholdSweep());
  }),
);
