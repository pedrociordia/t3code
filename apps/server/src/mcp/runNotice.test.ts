import { expect, it } from "@effect/vitest";
import { EnvironmentId, ProviderInstanceId, RunId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";

import { makeRun } from "../../testkit/PersistenceFixtures.ts";
import type { OrchestratorV2 } from "../orchestration-v2/Orchestrator.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "./McpInvocationContext.ts";
import { liveThreadShell, liveThreadsLayer } from "./McpToolAccess.testkit.ts";
import { notifyWhenRunEnds } from "./runNotice.ts";

const environmentId = EnvironmentId.make("environment:notice");
const director = ThreadId.make("director");
const runId = RunId.make("run:worker");
const now = DateTime.makeUnsafe(0);
const worker = liveThreadShell(ThreadId.make("worker"));

it.effect.each([true, false])(
  "a thread hears that the one it started stopped, and what to do if it answers for it: %s",
  (answersFor) =>
    Effect.gen(function* () {
      const threads = yield* ThreadManagement.ThreadManagementService;
      const sent = yield* Deferred.make<Parameters<OrchestratorV2["Service"]["dispatch"]>[0]>();
      yield* notifyWhenRunEnds({
        callerId: director,
        threadId: worker.id,
        projectId: worker.projectId,
        runId: runId,
        link: undefined,
        answersFor,
      }).pipe(
        Effect.provideService(ThreadManagement.ThreadManagementService, {
          ...threads,
          waitForThread: () =>
            Effect.succeed({
              threadId: worker.id,
              run: makeRun(worker.id, runId, now, { status: "completed" }),
              timedOut: false,
            }),
          dispatch: (command) =>
            Deferred.succeed(sent, command).pipe(Effect.as({ sequence: 1, storedEvents: [] })),
        }),
        Effect.provideService(McpInvocationContext.McpInvocationContext, {
          environmentId,
          requestNamespace: "notice",
          thread: {
            threadId: director,
            providerSessionId: "session",
            providerInstanceId: ProviderInstanceId.make("codex"),
          },
          client: undefined,
          issuedAt: 0,
          capabilities: new Set(["orchestration" as const]),
        }),
      );
      const command = yield* Deferred.await(sent);
      expect(command).toMatchObject({ type: "message.dispatch", threadId: director });
      expect(JSON.stringify(command).includes("t3_thread_organize")).toBe(answersFor);
    }).pipe(Effect.provide(liveThreadsLayer)),
);
