import {
  type ChatAttachment,
  CommandId,
  MessageId,
  OrchestratorMcpFailure,
} from "@t3tools/contracts";
import type { Tool } from "effect/ai";
import * as Digest from "effect/crypto/Digest";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as ServerSettings from "../../../serverSettings.ts";
import * as Claims from "../../../orchestration-v2/AttachmentClaims.ts";
import * as ThreadMessageIntake from "../../../orchestration-v2/ThreadMessageIntake.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import {
  assertOfficeSend,
  isThreadManagementError,
  threadManagementFailure,
} from "../../OrchestratorMcpService.ts";
import {
  assertSendableThread,
  dispatchFailure,
  newCommandId,
  readThread,
  unavailable,
} from "../../threadAccess.ts";
import { AttachmentToolkit } from "./tools.ts";
import * as PendingUploads from "./PendingUploads.ts";

type SendInput = Tool.Parameters<typeof AttachmentToolkit.tools.t3_thread_send_attachments>;

const sendIds = Effect.fn("mcp.attachmentSendIds")(function* (
  owner: string,
  threadId: string,
  input: SendInput,
) {
  if (input.clientRequestId === undefined) {
    const commandId = yield* newCommandId();
    return { commandId, messageId: MessageId.make(commandId) };
  }
  const digest = yield* Digest.Digest;
  const hash = (parts: readonly unknown[]) =>
    digest.digestHex(Digest.sha256, new TextEncoder().encode(JSON.stringify(parts)));
  const key = yield* hash([owner, input.clientRequestId]);
  // The command deduplicates by key. The message also binds the original payload, even
  // after pending ids have been replaced by thread-owned ids and the upload was discarded.
  const message = yield* hash([
    key,
    threadId,
    input.message ?? "",
    input.client,
    input.attachments.map((file) => [
      file.id,
      file.type,
      file.name,
      file.mimeType,
      file.sizeBytes,
      file.type === "file" && file.source?._tag,
    ]),
  ]);
  return {
    commandId: CommandId.make(`mcp:attachment-send:${key}`),
    messageId: MessageId.make(`mcp:attachment-message:${message}`),
  };
});

export function resolveAttachmentReferences(
  requested: ReadonlyArray<ChatAttachment>,
  stored: ReadonlyArray<ChatAttachment>,
) {
  const owned = new Map(stored.map((attachment) => [attachment.id, attachment]));
  return Effect.forEach(requested, (attachment) => {
    const canonical = Claims.attachmentIsPendingUpload(attachment)
      ? attachment
      : owned.get(attachment.id);
    return canonical === undefined
      ? Effect.fail(
          new OrchestratorMcpFailure({
            code: "invalid_request",
            message: "Attachments must be pending uploads or already belong to the target thread.",
          }),
        )
      : Effect.succeed(canonical);
  });
}

export const layer = McpToolAccess.toLayer(
  AttachmentToolkit,
  Effect.gen(function* () {
    const uploads = yield* PendingUploads.make;

    const send = Effect.fn("mcp.sendAttachments")(function* (owner: string, input: SendInput) {
      const { caller, projection, threads } = yield* readThread(
        input.threadId,
        ["messages"],
        input.attachments.every(Claims.attachmentIsPendingUpload) ? { messageIds: [] } : undefined,
      );
      yield* assertSendableThread(projection.thread, caller?.id);
      if (projection.thread.archivedAt !== null)
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "Unarchive the target thread before sending attachments.",
        });
      if (caller)
        yield* assertOfficeSend(
          yield* ServerSettings.ServerSettingsService,
          caller,
          projection.thread,
          input.client,
        );
      const { commandId, messageId } = yield* sendIds(
        (caller ? "thread:" : "client:") + owner,
        projection.thread.id,
        input,
      );
      if (input.clientRequestId !== undefined && (yield* threads.hasReceipt(commandId))) {
        const { runs, messages } = yield* threads
          .getProjectThreadRecords(
            { projectId: projection.thread.projectId, threadId: projection.thread.id },
            ["runs", "messages"],
            { messageIds: [messageId], runForMessageId: messageId },
          )
          .pipe(Effect.mapError(unavailable));
        const message = messages.find((candidate) => candidate.id === messageId);
        const run = runs.find((candidate) => candidate.id === message?.runId);
        if (!run)
          return yield* new OrchestratorMcpFailure({
            code: "invalid_request",
            message:
              "This clientRequestId was already used. Retry the original send with the same thread, message and attachments.",
          });
        return {
          threadId: projection.thread.id,
          messageId,
          runId: run.id,
          status: run.status,
        };
      }
      const now = yield* Clock.currentTimeMillis;
      if (
        input.attachments.some(
          (file) => Claims.attachmentIsPendingUpload(file) && !uploads.canSend(owner, file, now),
        )
      )
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "Send only your own completed uploads with their original file metadata.",
        });
      const attachments = yield* resolveAttachmentReferences(
        input.attachments,
        projection.messages.flatMap((message) => message.attachments),
      );
      const result = yield* ThreadMessageIntake.sendToThread({
        projectId: projection.thread.projectId,
        threadId: projection.thread.id,
        commandId,
        messageId,
        ...(caller === undefined ? {} : { senderThreadId: caller.id }),
        text: input.message ?? "",
        attachments,
        mode: "auto",
        createdBy: "agent",
        creationSource: "mcp",
      }).pipe(
        Effect.mapError((error) =>
          error._tag === "AttachmentClaimError"
            ? new OrchestratorMcpFailure({
                code: "orchestration_error",
                message: error.message,
              })
            : isThreadManagementError(error)
              ? threadManagementFailure(error)
              : dispatchFailure(error),
        ),
      );
      return {
        threadId: projection.thread.id,
        messageId,
        runId: result.run.id,
        status: result.run.status,
      };
    });

    return {
      // A pending upload belongs to its caller until a send claims it, so
      // linked callers may stage the uploads their own sends need.
      t3_attachment_prepare_upload: McpToolAccess.writes(
        (input) =>
          uploads.withOwner((owner, scope) => uploads.prepare(owner, input.upload, scope.origin)),
        { linkedCallers: "allowed" },
      ),
      t3_attachment_upload_chunk: McpToolAccess.writes(
        (input) => uploads.withOwner((owner) => uploads.accept(owner, input)),
        { linkedCallers: "allowed" },
      ),
      t3_attachment_discard: McpToolAccess.writes(
        (input) => uploads.withOwner((owner) => uploads.discard(owner, input.attachmentId)),
        { linkedCallers: "allowed" },
      ),
      t3_thread_send_attachments: McpToolAccess.writesThreads(
        (input) => [input.threadId],
        (input) => uploads.withOwner((owner) => send(owner, input)),
      ),
    };
  }),
);
