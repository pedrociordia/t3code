import {
  CommandId,
  MessageId,
  type EnvironmentId,
  type ThreadId,
  type RunId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import type { ThreadManagementServiceShape } from "./ThreadManagementService.ts";

const STOPPED_BELOW_YOU =
  " Review the original request, handoff, tests, push and memory. A turn ending never retires a director or lead. Return only authorized unfinished work to the same worker. Check newer attempts, active CI watches, pauses, pending decisions and outside waits first. No duplicate, automatic release or new permission. Verify delivery before archiving a finished worker.";

const noticeKey = (worker: ThreadId, run: RunId, environment?: EnvironmentId) =>
  `${environment ?? "here"}:${worker}:${run}`;

export const heldReviewKey = (director: ThreadId, worker: ThreadId, run: RunId) =>
  CommandId.make("server:office-review-held:" + JSON.stringify([director, worker, run]));

/** A read never re-enqueues a turn. Only ask about the current execution of a
 * current team member. A later notice consumes the marker without erasing history. */
export const reviewPending = Effect.fn("office.reviewPending")(function* (
  threads: Pick<ThreadManagementServiceShape, "hasReceipt">,
  director: ThreadId,
  worker: ThreadId,
  run: RunId,
) {
  return (
    (yield* threads.hasReceipt(heldReviewKey(director, worker, run))) &&
    !(yield* threads.hasReceipt(CommandId.make("server:launch-notice:" + noticeKey(worker, run))))
  );
});

/** An ordinary caller and the live office observer share the same durable receipt. */
export const deliverRunNotice = Effect.fn("office.deliverRunNotice")(function* (
  threads: Pick<ThreadManagementServiceShape, "dispatch" | "hasReceipt">,
  started: {
    callerId: ThreadId;
    threadId: ThreadId;
    link?: string | undefined;
    answersFor: boolean;
  },
  completion: { id: RunId; status: string },
  environmentId?: EnvironmentId,
) {
  const { status } = completion;
  // A restart, steering or delegated work can make several waiters converge on one result.
  // Use the effective execution for the durable command receipt, retaining old single-run ids.
  const key = noticeKey(started.threadId, completion.id, environmentId);
  const where = environmentId === undefined ? "" : ` environmentId ${environmentId}`;
  const commandId = CommandId.make(`server:launch-notice:${key}`);
  if (yield* threads.hasReceipt(commandId)) return;
  yield* threads.dispatch({
    type: "message.dispatch",
    commandId,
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
});
