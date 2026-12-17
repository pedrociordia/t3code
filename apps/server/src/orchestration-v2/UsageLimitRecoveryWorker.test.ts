import { assert, describe, it } from "@effect/vitest";
import {
  CommandId,
  EnvironmentId,
  MessageId,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  ProviderTurnId,
  RunId,
  ThreadId,
  TurnItemId,
  type OrchestrationV2DomainEvent,
  type ServerProvider,
} from "@t3tools/contracts";
import {
  makeProviderFailure,
  makeProviderRetryTurnItem,
} from "@t3tools/provider-core/server/failure";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import { checkpointWorkspace } from "@t3tools/provider-testing/replayWorkspace";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as McpToolkitSupport from "../../testkit/McpToolkitSupport.ts";
import * as OrchestratorMcpService from "../mcp/OrchestratorMcpService.ts";
import type { McpInvocationScope } from "../mcp/McpInvocationContext.ts";
import { descriptorOf } from "../peer/PeerLinks.testkit.ts";
import type { ProviderInstance } from "@t3tools/provider-core/server/driver";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ProviderInstanceRegistry from "../provider/ProviderInstanceRegistry.ts";
import * as Scheduler from "../scheduling/Scheduler.ts";
import * as ServerSettings from "../serverSettings.ts";
import { ClaudeProviderCapabilities } from "./Adapters/ClaudeAdapter.ts";
import * as AccountRotation from "./AccountRotation.ts";
import * as EffectWorker from "./EffectWorker.ts";
import * as EventSink from "./EventSink.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";
import * as UsageLimitRecoveryWorker from "./UsageLimitRecoveryWorker.ts";
import {
  makeRun,
  makeThread,
  runEvent,
  threadCreatedEvent,
  turnItemUpdatedEvent,
} from "../../testkit/PersistenceFixtures.ts";
import * as ProviderReplayHarness from "../../testkit/ProviderReplayHarness.ts";
import { limitRecoveryCommand } from "./usageLimitRecovery.ts";

const layerNoRotation = AccountRotation.layer.pipe(
  Layer.provide(ProviderInstanceRegistry.layerEmpty),
  Layer.provide(ServerSettings.layerTest()),
);

it.effect("idle sweeps skip SQL until the next wake time or a relevant event", () =>
  Effect.gen(function* () {
    const startMs = Date.parse("2026-07-01T09:00:00.000Z");
    yield* TestClock.setTime(startMs);
    const startAt = DateTime.makeUnsafe(startMs);
    const queries = yield* Queue.unbounded<number>();
    const settings = {
      autoResumeLimitedThreads: true,
      snoozeLimitedThreads: false,
    };

    const databaseLayer = SqlitePersistence.layerMemory;
    const baseRuntime = ProviderReplayHarness.layerWithRegistry(
      { name: "usage-limit-recovery-worker" },
      ProviderAdapterRegistry.layerFromAdapters([]),
      { databaseLayer, runEffectWorker: false, settings },
    );
    const observedProjectionStore = Layer.effect(
      ProjectionStore.ProjectionStoreV2,
      Effect.gen(function* () {
        const store = yield* ProjectionStore.ProjectionStoreV2;
        return ProjectionStore.ProjectionStoreV2.of({
          ...store,
          getLimitRecoveryCandidates: (now) =>
            Clock.currentTimeMillis.pipe(
              Effect.flatMap((nowMs) => Queue.offer(queries, nowMs - startMs)),
              Effect.andThen(store.getLimitRecoveryCandidates(now)),
            ),
        });
      }),
    ).pipe(Layer.provide(baseRuntime));

    const workerDeps = Layer.mergeAll(
      baseRuntime,
      observedProjectionStore,
      Scheduler.layer,
      ServerSettings.layerTest(settings),
      layerNoRotation,
    );

    const threadId = ThreadId.make("thread:limit-recovery-idle-sweep");
    const armedRunId = RunId.make("run:limit-recovery-armed");
    const failedRunId = RunId.make("run:limit-recovery-failed");

    yield* Effect.gen(function* () {
      const sink = yield* EventSink.EventSinkV2;
      // Seed one armed thread whose resetAt is 60s ahead so SQLite reports a 60s wake time.
      const thread = makeThread(threadId, startAt, {
        limitRecovery: {
          runId: armedRunId,
          resetAt: DateTime.formatIso(DateTime.makeUnsafe(startMs + 60_000)),
          autoResume: true,
        },
      });
      yield* sink.write({
        events: [
          threadCreatedEvent("event:limit-sweep:thread", thread, startAt),
          runEvent(
            "event:limit-sweep:armed-run",
            "run.created",
            makeRun(threadId, armedRunId, startAt, {
              status: "completed",
              completedAt: startAt,
            }),
            startAt,
          ),
        ],
      });

      yield* Layer.build(UsageLimitRecoveryWorker.layer);

      assert.equal(yield* Queue.take(queries), 0);
      // Eleven idle ticks before the recorded wake time, then the wake tick itself.
      yield* TestClock.adjust("60 seconds");
      assert.equal(yield* Queue.take(queries), 60_000);

      const streamingEvent: OrchestrationV2DomainEvent = turnItemUpdatedEvent(
        "event:limit-sweep:assistant-delta",
        {
          id: TurnItemId.make("item:limit-sweep:assistant"),
          threadId,
          runId: armedRunId,
          nodeId: null,
          providerThreadId: null,
          providerTurnId: null,
          nativeItemRef: null,
          parentItemId: null,
          ordinal: 1,
          status: "running",
          title: null,
          startedAt: DateTime.makeUnsafe(startMs + 60_000),
          completedAt: null,
          updatedAt: DateTime.makeUnsafe(startMs + 60_000),
          type: "assistant_message",
          messageId: MessageId.make("message:limit-sweep:assistant"),
          text: "working",
          streaming: true,
        },
        DateTime.makeUnsafe(startMs + 60_000),
      );
      yield* sink.write({ events: [streamingEvent] });
      yield* TestClock.adjust("30 seconds");

      const failedAt = DateTime.makeUnsafe(startMs + 90_000);
      yield* sink.write({
        events: [
          runEvent(
            "event:limit-sweep:failed-run",
            "run.updated",
            makeRun(threadId, failedRunId, failedAt, {
              ordinal: 2,
              status: "failed",
              completedAt: failedAt,
            }),
            failedAt,
          ),
        ],
      });
      yield* TestClock.adjust("5 seconds");
      // A streaming item does not wake the worker; the failed run does on the 95s tick.
      assert.equal(yield* Queue.take(queries), 95_000);
    }).pipe(Effect.provide(workerDeps));
  }),
);

const HOUR_MS = 60 * 60 * 1000;
const nowMs = Date.parse("2026-10-19T12:00:00.000Z");

const failedThread = (failedAgoMs: number, resetAgoMs: number) => {
  const failedAt = DateTime.makeUnsafe(nowMs - failedAgoMs);
  const candidate: ProjectionStore.ProjectionLimitRecoveryCandidate = {
    id: ThreadId.make("thread:limited"),
    status: "failed",
    lastErrorClass: "usage_limit",
    usageLimitResetAt: DateTime.formatIso(DateTime.makeUnsafe(nowMs - resetAgoMs)),
    latestRunId: RunId.make("run:limited"),
    latestRunCompletedAt: failedAt,
    updatedAt: failedAt,
    archivedAt: null,
    settledOverride: null,
    pendingRuntimeRequest: null,
    limitRecovery: null,
    snoozedUntil: null,
  };
  return candidate;
};

describe("limitRecoveryCommand arming", () => {
  it("does not freshly arm a failure whose reset passed days ago", () => {
    const thread = failedThread(5 * 24 * HOUR_MS, 4 * 24 * HOUR_MS);
    assert.isNull(limitRecoveryCommand(thread, true, nowMs));
    assert.isNull(limitRecoveryCommand(thread, true, nowMs, true));
  });

  it("still arms a failure whose reset only just passed", () => {
    const thread = failedThread(6 * HOUR_MS, HOUR_MS);
    const arm = limitRecoveryCommand(thread, true, nowMs);
    assert.equal(arm?.type, "thread.metadata.update");
  });

  it.effect.each([
    { cancel: "after its limit", cancelStatus: "failed", resumed: false },
    { cancel: "as its limit lands", cancelStatus: "cancel_requested", resumed: false },
    { cancel: "never", cancelStatus: null, resumed: true },
  ] as const)(
    "a delegated child whose task is cancelled $cancel resumes at the reset: $resumed",
    ({ cancel, cancelStatus, resumed }) =>
      Effect.gen(function* () {
        const driver = ProviderDriverKind.make("claudeAgent");
        const instanceId = ProviderInstanceId.make("claudeAgent");
        const modelSelection = { instanceId, model: "claude-test" };
        const cwd = yield* checkpointWorkspace("task-cancel-usage-limit");
        let limitInFlight: Effect.Effect<void> = Effect.void;
        const turns: Array<McpToolkitSupport.ScriptedStartedTurn> = [];
        const adapter = McpToolkitSupport.makeScriptedProviderAdapter({
          instanceId,
          driver,
          model: modelSelection.model,
          cwd,
          capabilities: ClaudeProviderCapabilities,
          turns,
          onInterrupt: () => Effect.suspend(() => limitInFlight),
        });
        const sweeps = new Map<string, Effect.Effect<void>>();
        const base = McpToolkitSupport.makeMcpTestBaseLayer({
          prefix: "t3-task-cancel-usage-limit-",
          name: "task-cancel-usage-limit",
          adapterRegistry: ProviderAdapterRegistry.layerSingle(adapter),
          settings: { autoResumeLimitedThreads: true },
          environmentDescriptor: descriptorOf(
            EnvironmentId.make("environment:task-cancel-limit"),
            "Task Cancel Limit",
          ),
        });
        const layerTest = Layer.merge(
          OrchestratorMcpService.layer,
          UsageLimitRecoveryWorker.layer.pipe(
            Layer.provide(
              Layer.succeed(Scheduler.Scheduler, {
                register: <E, R>(name: string, work: Effect.Effect<void, E, R>) =>
                  Effect.gen(function* () {
                    const context = yield* Effect.context<R>();
                    sweeps.set(name, work.pipe(Effect.provideContext(context), Effect.orDie));
                  }),
              }),
            ),
            Layer.provide(layerNoRotation),
          ),
        ).pipe(Layer.provideMerge(base));

        yield* Effect.gen(function* () {
          const service = yield* OrchestratorMcpService.OrchestratorMcpService;
          const orchestrator = yield* Orchestrator.OrchestratorV2;
          const worker = yield* EffectWorker.OrchestrationEffectWorkerV2;
          const parentThreadId = ThreadId.make("thread:task-cancel-limit-parent");
          const watch = (predicate: (event: OrchestrationV2DomainEvent) => boolean) =>
            orchestrator.streamDomainEvents.pipe(
              Stream.filter(predicate),
              Stream.take(1),
              Stream.runDrain,
              Effect.forkScoped,
            );
          const turnRunning = () =>
            watch(
              (event) =>
                event.type === "provider-turn.updated" && event.payload.status === "running",
            );
          yield* orchestrator.dispatch({
            type: "thread.create",
            commandId: CommandId.make("create-parent"),
            threadId: parentThreadId,
            projectId: ProjectId.make("project:task-cancel-limit"),
            title: "Parent",
            modelSelection,
            runtimeMode: "full-access",
            interactionMode: "default",
            branch: null,
            worktreePath: cwd,
            createdBy: "user",
            creationSource: "web",
          });
          const parentRunning = yield* turnRunning();
          yield* orchestrator.dispatch({
            type: "message.dispatch",
            commandId: CommandId.make("start-parent"),
            threadId: parentThreadId,
            messageId: MessageId.make("message:start-parent"),
            text: "Delegate a review",
            attachments: [],
            dispatchMode: { type: "start_immediately" },
            createdBy: "user",
            creationSource: "web",
          });
          yield* worker.drain();
          yield* Fiber.join(parentRunning);
          const parentRun = (yield* orchestrator.getThreadProjection(parentThreadId)).runs[0]!;
          const childRunning = yield* turnRunning();
          yield* orchestrator.dispatch({
            type: "delegated_task.request",
            commandId: CommandId.make("delegate"),
            parentThreadId,
            parentRunId: parentRun.id,
            parentNodeId: parentRun.rootNodeId!,
            task: "Review the change",
            modelSelection,
            runtimeMode: "full-access",
            interactionMode: "default",
            completionWake: "always",
            createdBy: "agent",
            creationSource: "mcp",
          });
          yield* worker.drain();
          yield* Fiber.join(childRunning);
          const task = (yield* orchestrator.getThreadProjection(parentThreadId)).subagents[0]!;
          const childThreadId = task.childThreadId!;
          const child = turns.find((entry) => entry.turn.threadId === childThreadId)!;
          const childTurn = (yield* orchestrator.getThreadProjection(childThreadId))
            .providerTurns[0]!;
          const sweep = Effect.andThen(
            Effect.suspend(() => sweeps.get("usage-limit-recovery")!),
            worker.drain(),
          );
          const scope: McpInvocationScope = {
            environmentId: EnvironmentId.make("environment:task-cancel-limit"),
            requestNamespace: "provider-session:task-cancel-limit",
            thread: {
              threadId: parentThreadId,
              providerSessionId: "provider-session:task-cancel-limit",
              providerInstanceId: instanceId,
            },
            client: undefined,
            capabilities: new Set(["orchestration"]),
            issuedAt: 1,
          };
          const cancelTask = Effect.gen(function* () {
            const result = yield* service.cancelTask(scope, {
              taskId: task.id,
              clientRequestId: "cancel-task",
            });
            yield* worker.drain();
            return result.status;
          });
          const now = yield* DateTime.now;
          const childFailed = yield* watch(
            (event) =>
              event.type === "run.updated" &&
              event.payload.id === child.turn.runId &&
              event.payload.status === "failed",
          );
          const hitLimit = Effect.forEach(
            [
              {
                type: "provider_turn.updated",
                driver,
                providerTurn: { ...childTurn, status: "failed", completedAt: now },
              },
              {
                type: "turn.terminal",
                driver,
                providerThreadId: childTurn.providerThreadId,
                providerTurnId: childTurn.id,
                runOrdinal: child.turn.runOrdinal,
                failureItemOrdinal: 1,
                status: "failed",
                failure: {
                  class: "usage_limit",
                  message: "Claude usage limit reached.",
                  code: null,
                  retryable: null,
                  resetAt: DateTime.formatIso(DateTime.add(now, { minutes: 1 })),
                },
                threadDisposition: "reusable",
              },
            ] satisfies ReadonlyArray<ProviderAdapter.ProviderAdapterEvent>,
            (event) => Queue.offer(child.events, event),
            { discard: true },
          );
          let cancelled: string | null = null;
          if (cancel === "as its limit lands") {
            limitInFlight = hitLimit;
            cancelled = yield* cancelTask;
          } else {
            yield* hitLimit;
          }
          yield* Fiber.join(childFailed);
          yield* worker.drain();
          yield* sweep;
          if (cancel === "after its limit") cancelled = yield* cancelTask;
          assert.equal(cancelled, cancelStatus);
          yield* TestClock.adjust("1 minute");
          yield* sweep;
          const childAfter = yield* orchestrator.getThreadProjection(childThreadId);
          assert.deepEqual(
            childAfter.messages.flatMap((message) =>
              message.role === "user" ? [message.text] : [],
            ),
            resumed ? ["Review the change", "Continue where you left off."] : ["Review the change"],
          );
        }).pipe(Effect.provide(layerTest));
      }),
  );
});

describe("account rotation at a usage limit", () => {
  const driver = ProviderDriverKind.make("claudeAgent");
  const [first, second, third] = ["claudeAgent", "claude-second", "claude-third"].map((id) =>
    ProviderInstanceId.make(id),
  ) as [ProviderInstanceId, ProviderInstanceId, ProviderInstanceId];

  /** Each run gets one scripted outcome, in order; the last one is left running. */
  type Limit =
    | "fails"
    | "waits"
    | "retries soon"
    | "stopped, then fails"
    | "passes the threshold"
    | "passes the threshold during a tool";
  it.effect.each<{
    name: string;
    rotation: ReadonlyArray<ProviderInstanceId>;
    limits: ReadonlyArray<Limit>;
    accounts: ReadonlyArray<ProviderInstanceId>;
  }>([
    {
      name: "continues a failed turn",
      rotation: [first, second],
      limits: ["fails"],
      accounts: [first, second],
    },
    {
      name: "continues a turn that waits for the reset",
      rotation: [first, second],
      limits: ["waits"],
      accounts: [first, second],
    },
    {
      name: "tries each account once",
      rotation: [first, second, third],
      limits: ["waits", "fails", "waits"],
      accounts: [first, second, third],
    },
    {
      name: "leaves a short retry alone",
      rotation: [first, second],
      limits: ["retries soon"],
      accounts: [first],
    },
    {
      name: "leaves a stopped turn alone",
      rotation: [first, second],
      limits: ["stopped, then fails"],
      accounts: [first],
    },
    { name: "stays off when not listed", rotation: [], limits: ["fails"], accounts: [first] },
    {
      name: "moves a running turn once its account passes the threshold",
      rotation: [first, second],
      limits: ["passes the threshold"],
      accounts: [first, second],
    },
    {
      name: "lets a running tool finish before moving",
      rotation: [first, second],
      limits: ["passes the threshold during a tool"],
      accounts: [first],
    },
    {
      name: "stays when every account passed the threshold",
      rotation: [first, second],
      limits: ["passes the threshold", "passes the threshold"],
      accounts: [first, second],
    },
  ])("$name", ({ rotation, limits, accounts }) =>
    Effect.gen(function* () {
      const cwd = yield* checkpointWorkspace("account-rotation-limit");
      const turns: Array<McpToolkitSupport.ScriptedStartedTurn> = [];
      const settleTurn = (
        entry: McpToolkitSupport.ScriptedStartedTurn,
        outcome: "failed" | "interrupted",
      ) =>
        Effect.gen(function* () {
          const now = yield* DateTime.now;
          const providerTurnId = ProviderTurnId.make(`provider-turn:${entry.turn.attemptId}`);
          const terminal = {
            type: "turn.terminal",
            driver,
            providerThreadId: entry.turn.providerThread.id,
            providerTurnId,
            runOrdinal: entry.turn.runOrdinal,
            threadDisposition: "reusable",
          } as const;
          const events: ReadonlyArray<ProviderAdapter.ProviderAdapterEvent> = [
            {
              type: "provider_turn.updated",
              driver,
              providerTurn: {
                id: providerTurnId,
                providerThreadId: entry.turn.providerThread.id,
                nodeId: entry.turn.rootNodeId,
                runAttemptId: entry.turn.attemptId,
                nativeTurnRef: null,
                ordinal: entry.turn.providerTurnOrdinal,
                status: outcome,
                startedAt: now,
                completedAt: now,
              },
            },
            outcome === "interrupted"
              ? { ...terminal, status: "interrupted", failure: null }
              : { ...terminal, status: "failed", failureItemOrdinal: 1, failure: limitFailure },
          ];
          yield* Effect.forEach(events, (event) => Queue.offer(entry.events, event), {
            discard: true,
          });
        });
      const limitFailure = makeProviderFailure({
        class: "usage_limit",
        code: "api_error_429",
        message: "Claude API rate limit.",
        retryable: true,
      });
      const adapters = [first, second, third].map((instanceId) =>
        McpToolkitSupport.makeScriptedProviderAdapter({
          instanceId,
          driver,
          model: "claude-test",
          cwd,
          capabilities: ClaudeProviderCapabilities,
          turns,
          onInterrupt: ({ providerTurnId }) =>
            Effect.suspend(() => {
              const entry = turns.find(
                (candidate) => `provider-turn:${candidate.turn.attemptId}` === providerTurnId,
              );
              if (entry === undefined) return Effect.void;
              const stopped = limits[turns.indexOf(entry)] === "stopped, then fails";
              return settleTurn(entry, stopped ? "failed" : "interrupted");
            }),
        }),
      );
      const usedPercent = new Map<ProviderInstanceId, number>();
      const sweeps: Array<Effect.Effect<void>> = [];
      const snapshot = (instanceId: ProviderInstanceId): ServerProvider => ({
        instanceId,
        driver,
        enabled: true,
        installed: true,
        version: null,
        status: "ready",
        auth: { status: "authenticated" },
        checkedAt: "2026-12-15T12:00:00.000Z",
        models: [],
        slashCommands: [],
        skills: [],
        continuation: { groupKey: "claude:projects:/Users/me/.claude/projects" },
        // The 429 can arrive while the bars still read below the threshold.
        usageLimits: {
          checkedAt: "2026-12-15T12:00:00.000Z",
          windows: [
            {
              id: "session",
              kind: "session",
              label: "Session",
              usedPercent: usedPercent.get(instanceId) ?? 40,
            },
          ],
        },
      });
      const providerInstances = {
        getInstance: (instanceId: ProviderInstanceId) =>
          Effect.succeed({
            snapshot: { getSnapshot: Effect.sync(() => snapshot(instanceId)) },
          } as ProviderInstance),
      };
      const layerTest = UsageLimitRecoveryWorker.layer.pipe(
        Layer.provide(
          AccountRotation.layer.pipe(
            Layer.provide(
              Layer.effect(
                ProviderInstanceRegistry.ProviderInstanceRegistry,
                Effect.map(ProviderInstanceRegistry.ProviderInstanceRegistry, (empty) => ({
                  ...empty,
                  ...providerInstances,
                })),
              ).pipe(Layer.provide(ProviderInstanceRegistry.layerEmpty)),
            ),
          ),
        ),
        Layer.provide(
          Layer.succeed(Scheduler.Scheduler, {
            register: <E, R>(_name: string, work: Effect.Effect<void, E, R>) =>
              Effect.gen(function* () {
                const context = yield* Effect.context<R>();
                sweeps.push(work.pipe(Effect.provideContext(context), Effect.orDie));
              }),
          }),
        ),
        Layer.provideMerge(
          McpToolkitSupport.makeMcpTestBaseLayer({
            prefix: "t3-account-rotation-limit-",
            name: "account-rotation-limit",
            adapterRegistry: ProviderAdapterRegistry.layerFromAdapters(adapters),
            settings: {
              accountRotation: { enabled: true, instanceIds: rotation },
              providerInstances: { [second]: { driver }, [third]: { driver } },
            },
            runEffectWorker: true,
            providerInstances,
          }),
        ),
      );

      yield* Effect.gen(function* () {
        const orchestrator = yield* Orchestrator.OrchestratorV2;
        const threadId = ThreadId.make("thread:account-rotation-limit");
        const watch = (predicate: (event: OrchestrationV2DomainEvent) => boolean) =>
          orchestrator.streamDomainEvents.pipe(
            Stream.filter(predicate),
            Stream.take(1),
            Stream.runDrain,
            Effect.forkScoped({ startImmediately: true }),
          );
        const turnRunning = watch(
          (event) => event.type === "provider-turn.updated" && event.payload.status === "running",
        );
        yield* orchestrator.dispatch({
          type: "thread.create",
          commandId: CommandId.make("create"),
          threadId,
          projectId: ProjectId.make("project:account-rotation-limit"),
          title: "Rotation",
          modelSelection: { instanceId: first, model: "claude-test" },
          runtimeMode: "full-access",
          interactionMode: "default",
          branch: null,
          worktreePath: cwd,
          createdBy: "user",
          creationSource: "web",
        });
        let started = yield* turnRunning;
        yield* orchestrator.dispatch({
          type: "message.dispatch",
          commandId: CommandId.make("start"),
          threadId,
          messageId: MessageId.make("message:start"),
          text: "Do the work",
          attachments: [],
          dispatchMode: { type: "start_immediately" },
          createdBy: "user",
          creationSource: "web",
        });

        for (const [index, limit] of limits.entries()) {
          yield* Fiber.join(started);
          const entry = turns[index]!;
          started = yield* turnRunning;
          const limitSeen = yield* watch(
            (event) =>
              (event.type === "run.updated" && event.payload.status === "failed") ||
              (event.type === "turn-item.updated" && event.payload.type === "error"),
          );
          if (limit === "stopped, then fails") {
            yield* orchestrator.dispatch({
              type: "run.interrupt",
              commandId: CommandId.make("stop"),
              threadId,
              runId: entry.turn.runId,
              reason: "Stopped",
            });
          } else if (
            limit === "passes the threshold" ||
            limit === "passes the threshold during a tool"
          ) {
            if (limit === "passes the threshold during a tool") {
              const toolSeen = yield* watch(
                (event) =>
                  event.type === "turn-item.updated" && event.payload.type === "command_execution",
              );
              const now = yield* DateTime.now;
              yield* Queue.offer(entry.events, {
                type: "turn_item.updated",
                driver,
                turnItem: {
                  id: TurnItemId.make("item:tool"),
                  threadId,
                  runId: entry.turn.runId,
                  nodeId: entry.turn.rootNodeId,
                  providerThreadId: entry.turn.providerThread.id,
                  providerTurnId: ProviderTurnId.make(`provider-turn:${entry.turn.attemptId}`),
                  nativeItemRef: null,
                  parentItemId: null,
                  ordinal: 1,
                  status: "running",
                  title: null,
                  startedAt: now,
                  completedAt: null,
                  updatedAt: now,
                  type: "command_execution",
                  input: "sleep 60",
                },
              });
              yield* Fiber.join(toolSeen);
            }
            usedPercent.set(entry.turn.modelSelection.instanceId, 90);
            yield* Effect.forEach(sweeps, (sweep) => sweep, { discard: true });
            continue;
          } else if (limit === "waits" || limit === "retries soon") {
            const now = yield* DateTime.now;
            yield* Queue.offer(entry.events, {
              type: "turn_item.updated",
              driver,
              turnItem: makeProviderRetryTurnItem({
                driver,
                threadId,
                runId: entry.turn.runId,
                nodeId: entry.turn.rootNodeId,
                providerThreadId: entry.turn.providerThread.id,
                providerTurnId: ProviderTurnId.make(`provider-turn:${entry.turn.attemptId}`),
                itemOrdinal: 1,
                failure: limitFailure,
                retry: {
                  attempt: 1,
                  maxAttempts: 300,
                  retryDelayMs: limit === "waits" ? 21_180_000 : 4_000,
                },
                status: "running",
                startedAt: now,
                updatedAt: now,
              }),
            });
          } else {
            yield* settleTurn(entry, "failed");
          }
          yield* Fiber.join(limitSeen);
        }
        if (accounts.length > limits.length) yield* Fiber.join(started);
        // Shares the thread lock with the worker, so nothing it would still do is pending after this.
        yield* orchestrator.continueOnNextAccount({ threadId, runId: turns.at(-1)!.turn.runId });

        const { thread, runs } = yield* orchestrator.getThreadProjection(threadId);
        assert.deepEqual(
          turns.map(({ turn }) => turn.modelSelection.instanceId),
          accounts,
        );
        assert.equal(runs.length, accounts.length);
        assert.equal(thread.modelSelection.instanceId, accounts.at(-1));
      }).pipe(Effect.provide(layerTest));
    }),
  );
});
