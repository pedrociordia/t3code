import { MAX_ATTACHMENTS, MAX_CHUNK_BYTES, McpAttachmentInput, UploadChunkInput } from "./input.ts";
import {
  AgentAttachmentCreateUploadUrlInput,
  AttachmentCreateUploadUrlResult,
  AttachmentDeleteInput,
  MessageId,
  NonNegativeInt,
  OrchestratorMcpClientRequestId,
  OrchestratorMcpThreadSendInput,
  RunId,
  ThreadId,
  OrchestrationV2RunStatus,
  OrchestratorMcpFailure,
} from "@t3tools/contracts";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { Tool, Toolkit } from "effect/ai";
import * as ServerSecretStore from "../../../auth/ServerSecretStore.ts";
import * as ServerConfig from "../../../config.ts";
import * as ServerSettings from "../../../serverSettings.ts";
import * as DocumentText from "../../../provider/DocumentText.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const shared = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    ServerConfig.ServerConfig,
    ServerSecretStore.ServerSecretStore,
    FileSystem.FileSystem,
    SecureRandom.SecureRandom,
  ],
};
const AttachmentUploadTool = Tool.make("t3_attachment_prepare_upload", {
  ...shared,
  description:
    "Get an upload URL. POST the file's exact bytes to `uploadUrl` (else this server's `relativeUrl`), then send via `t3_thread_send_attachments` with the returned `attachmentId`. For MCP-only uploads use `t3_attachment_upload_chunk` directly.",
  parameters: Schema.Struct({ upload: AgentAttachmentCreateUploadUrlInput }),
  success: Schema.Struct({
    ...AttachmentCreateUploadUrlResult.fields,
    uploadUrl: Schema.optionalKey(Schema.String),
  }),
}).annotate(Tool.Destructive, true);
const AttachmentChunkTool = Tool.make("t3_attachment_upload_chunk", {
  ...shared,
  dependencies: [...shared.dependencies, Digest.Digest, Path.Path, DocumentText.DocumentText],
  description: `Upload through MCP without a URL. Repeat clientRequestId per file, upload metadata and whole-file SHA-256 hex. Send padded base64 of up to ${MAX_CHUNK_BYTES} raw bytes at offsetBytes 0 then nextOffsetBytes. Retry the same block safely. Pass the completed attachment to t3_thread_send_attachments before expiresAt, then t3_attachment_discard by attachmentId.`,
  parameters: UploadChunkInput,
  success: Schema.Struct({
    attachmentId: AttachmentCreateUploadUrlResult.fields.attachmentId,
    expiresAt: Schema.Number,
    nextOffsetBytes: NonNegativeInt,
    complete: Schema.Boolean,
    sha256: Schema.optionalKey(Schema.String),
    attachment: Schema.optionalKey(McpAttachmentInput),
  }),
}).annotate(Tool.Destructive, true);
const AttachmentDiscardTool = Tool.make("t3_attachment_discard", {
  ...shared,
  description: "Discard a pending upload (not a sent attachment).",
  parameters: AttachmentDeleteInput,
  success: Schema.Struct({}),
}).annotate(Tool.Destructive, true);
const AttachmentSendTool = Tool.make("t3_thread_send_attachments", {
  ...shared,
  dependencies: [
    ...shared.dependencies,
    ServerSettings.ServerSettingsService,
    DocumentText.DocumentText,
    Digest.Digest,
  ],
  description:
    "Send your pending uploads or target-owned files as one message. Outside clients must pass threadId. Reuse clientRequestId and identical arguments to retry safely. Target modes cannot exceed yours. Success does not mean the provider read them or finished.",
  parameters: Schema.Struct({
    threadId: Schema.optional(ThreadId),
    client: OrchestratorMcpThreadSendInput.fields.client,
    clientRequestId: Schema.optional(OrchestratorMcpClientRequestId),
    message: Schema.optional(Schema.String.check(Schema.isMaxLength(120000))),
    attachments: Schema.Array(McpAttachmentInput).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(MAX_ATTACHMENTS),
    ),
  }),
  success: Schema.Struct({
    threadId: ThreadId,
    messageId: MessageId,
    runId: RunId,
    status: OrchestrationV2RunStatus,
  }),
})
  .annotate(Tool.Destructive, true)
  .annotate(Tool.OpenWorld, true);
export const AttachmentToolkit = Toolkit.make(
  AttachmentUploadTool,
  AttachmentChunkTool,
  AttachmentDiscardTool,
  AttachmentSendTool,
);
