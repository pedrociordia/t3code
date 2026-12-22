import {
  AgentAttachmentCreateUploadUrlInput,
  AgentChatFileAttachment,
  ChatImageAttachment,
  NonNegativeInt,
  OrchestratorMcpClientRequestId,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";

// Keep screenshot provenance in app metadata; its recursive tree breaks model tool schemas.
export const McpAttachmentInput = Schema.Union([
  ChatImageAttachment.mapFields(Struct.omit(["source"])),
  AgentChatFileAttachment,
]);

export const MAX_ATTACHMENTS = 8;
// 196608 base64 characters leave room for metadata in the 256000-byte queue.
export const MAX_CHUNK_BYTES = 147_456;
export const UploadChunkInput = Schema.Struct({
  clientRequestId: OrchestratorMcpClientRequestId,
  upload: AgentAttachmentCreateUploadUrlInput,
  sha256: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/i)),
  offsetBytes: NonNegativeInt,
  dataBase64: Schema.String.check(
    Schema.isMinLength(4),
    Schema.isMaxLength((MAX_CHUNK_BYTES / 3) * 4),
  ),
});
