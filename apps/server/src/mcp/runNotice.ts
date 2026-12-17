import {
  CommandId,
  type EnvironmentId,
  MessageId,
  type ProjectId,
  type RunId,
  type ThreadId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";

import { runOutcome } from "../orchestration-v2/RestartBackgroundNote.ts";
import * as PeerForwarding from "../peer/PeerForwarding.ts";
import { loadCaller } from "./threadAccess.ts";

const NOTICE_WAIT_MS = 24 * 60 * 60 * 1000;

const STOPPED_BELOW_YOU =
  " Check the actual result, tests and handover. This is a turn boundary, never authorization to retire or archive a director or lead, even when empty. Keep pending decisions and pauses. Check the original user instructions and existing work before sending actionable work back to its owner. Do not start a duplicate turn.";

/**
 * Queues one message to the caller once a run it started in another thread, and the work that run
 * delegated, end. Best effort and detached from the tool call: a restart, a lost link or any error
 * drops it. Stable ids make a retry's second notice a replay.
 */
export const notifyWhenRunEnds = Effect.fn("mcp.notifyWhenRunEnds")(
  function* (
    started: {
      readonly callerId: ThreadId;
      readonly threadId: ThreadId;
      readonly projectId: ProjectId;
      readonly runId: RunId;
      readonly link: string | undefined;
      /** The caller answers for this thread in the office, so a stop is its to act on. */
      readonly answersFor: boolean;
    },
    environmentId?: EnvironmentId,
  ) {
    const { scope, threads } = yield* loadCaller();
    const forwarding = yield* Effect.serviceOption(PeerForwarding.PeerForwarding);
    const wait = { threadId: started.threadId, runId: started.runId };
    const completion =
      environmentId === undefined
        ? yield* threads
            .waitForThread({
              ...wait,
              projectId: started.projectId,
              timeoutMs: NOTICE_WAIT_MS,
              untilDelegatedWorkSettled: true,
            })
            .pipe(
              Effect.map((result) => {
                const run = result.timedOut ? undefined : (result.resultRun ?? result.run);
                return run == null ? undefined : { status: runOutcome(run), id: run.id };
              }),
            )
        : Option.isNone(forwarding)
          ? undefined
          : yield* forwarding.value
              .waitForThread(scope, environmentId, {
                ...wait,
                timeoutMs: 45_000,
                untilDelegatedWorkSettled: true,
              })
              .pipe(
                Effect.repeat({
                  while: (result) => result.timedOut,
                  schedule: Schedule.spaced("1 second"),
                }),
                Effect.timeoutOption(NOTICE_WAIT_MS),
                Effect.map(
                  Option.match({
                    onNone: () => undefined,
                    onSome: (result) => ({
                      status: result.resultRun?.status ?? result.status,
                      id: result.resultRun?.runId ?? result.runId ?? started.runId,
                    }),
                  }),
                ),
              );
    // An archived or deleted caller is not woken; loadCaller refuses a deleted one.
    const { caller } = yield* loadCaller();
    if (
      completion === undefined ||
      caller === undefined ||
      caller.id !== started.callerId ||
      caller.archivedAt !== null ||
      caller.snoozedUntil != null ||
      caller.limitRecovery != null
    )
      return;
    const { status } = completion;
    // A restart, steering or delegated work can make several waiters converge on one result.
    // Use the effective execution for the durable command receipt, retaining old single-run ids.
    const key = `${environmentId ?? "here"}:${started.threadId}:${completion.id}`;
    const where = environmentId === undefined ? "" : ` environmentId ${environmentId}`;
    yield* threads.dispatch({
      type: "message.dispatch",
      commandId: CommandId.make(`server:launch-notice:${key}`),
      threadId: started.callerId,
      messageId: MessageId.make(`message:launch-notice:${key}`),
      text: `The thread you ${started.answersFor ? "put to work" : "launched"}, ${started.link ?? started.threadId}, ended: ${status}. Read it with t3_thread_read threadId ${started.threadId}${where}.${started.answersFor ? STOPPED_BELOW_YOU : ""}`,
      notification: {
        source: { kind: "system" },
        outcome:
          status === "completed" || status === "failed"
            ? status
            : status === "cancelled" || status === "interrupted"
              ? "cancelled"
              : "unknown",
        summary: `${started.answersFor ? "Office thread" : "Launched thread"} ${status}`,
      },
      attachments: [],
      dispatchMode: { type: "queue_after_active" },
      createdBy: "agent",
      creationSource: "server",
    });
  },
  (effect) => effect.pipe(Effect.ignoreCause({ log: true }), Effect.forkDetach, Effect.asVoid),
);
