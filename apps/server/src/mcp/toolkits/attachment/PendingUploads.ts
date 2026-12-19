import {
  ATTACHMENT_UPLOAD_URL_TTL_MS,
  type ChatAttachment,
  OrchestratorMcpFailure,
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
} from "@t3tools/contracts";
import * as KeyedLock from "@t3tools/shared/KeyedLock";
import * as Clock from "effect/Clock";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as AssetSigner from "../../../assets/AssetSigner.ts";
import * as Upload from "../../../assets/AttachmentUpload.ts";
import * as PendingUploadOwners from "../../../assets/PendingUploadOwners.ts";
import { resolveAttachmentPathById } from "../../../attachmentStore.ts";
import * as GrokBotLink from "../../../peer/GrokBotLink.ts";
import * as ServerConfig from "../../../config.ts";
import * as Invocation from "../../McpInvocationContext.ts";
import { unavailable } from "../../threadAccess.ts";
import { MAX_ATTACHMENTS, MAX_CHUNK_BYTES, type UploadChunkInput } from "./input.ts";

type Chunk = typeof UploadChunkInput.Type;

interface Transfer {
  readonly owner: string;
  readonly key: string;
  readonly claims: Upload.AttachmentUploadClaims;
  readonly upload: Chunk["upload"];
  readonly sha256: string;
  received: number;
  // Drop the buffer on publication. Only the receipt remains to answer retries.
  buffer: Buffer | undefined;
}

const invalid = (message: string) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message });

const matchesPublishedBytes = Effect.fn("PendingUploads.matchesPublishedBytes")(function* (
  attachmentId: string,
  offset: number,
  bytes: Buffer,
) {
  const { attachmentsDir } = yield* ServerConfig.ServerConfig;
  const path = resolveAttachmentPathById({ attachmentsDir, attachmentId });
  if (path === null) return false;
  const files = yield* FileSystem.FileSystem;
  const chunks = yield* files
    .stream(path, { offset, bytesToRead: bytes.length })
    .pipe(Stream.runCollect, Effect.mapError(unavailable));
  return bytes.equals(Buffer.concat(chunks));
});

export const make = Effect.gen(function* () {
  const link = yield* Effect.serviceOption(GrokBotLink.GrokBotLink);
  const signer = yield* AssetSigner.AssetSigner;
  const owners = yield* PendingUploadOwners.PendingUploadOwners;
  const locks = yield* KeyedLock.make<string>();
  const transfers = new Map<string, Transfer>();

  const remove = Effect.fn("PendingUploads.remove")(function* (id: string) {
    // The intake copies claimed files to their own thread. Only remove the staging copy.
    yield* Upload.deletePendingAttachment(id);
    transfers.delete(id);
    yield* owners.forget(id);
  }, Effect.uninterruptible);

  const expire = Effect.fn("PendingUploads.expire")(function* (owner: string) {
    const now = yield* Clock.currentTimeMillis;
    for (const [id, transfer] of transfers) {
      if (transfer.owner !== owner || transfer.claims.expiresAt > now) continue;
      yield* remove(id);
    }
  });

  yield* Effect.gen(function* () {
    yield* Effect.sleep(Math.min(60_000, ATTACHMENT_UPLOAD_URL_TTL_MS));
    for (const owner of new Set(Array.from(transfers.values(), (entry) => entry.owner))) {
      yield* locks.withLock(owner, expire(owner));
    }
  }).pipe(Effect.forever, Effect.forkScoped);

  const withOwner = Effect.fn("PendingUploads.withOwner")(function* <A, E, R>(
    use: (owner: string, scope: Invocation.McpInvocationScope) => Effect.Effect<A, E, R>,
  ) {
    const scope = yield* Invocation.McpInvocationContext;
    if (scope.client === undefined && scope.thread === undefined) {
      return yield* new OrchestratorMcpFailure({
        code: "capability_denied",
        message: "Attachments require an authenticated client or thread.",
      });
    }
    // Only the session the link issued may keep its uploads across a transport renewal.
    const owner =
      scope.client && Option.isSome(link)
        ? (link.value.uploadOwner(scope.client.sessionId) ?? Invocation.pendingUploadOwner(scope))
        : Invocation.pendingUploadOwner(scope);
    return yield* locks.withLock(
      owner,
      expire(owner).pipe(Effect.andThen(() => use(owner, scope))),
    );
  });

  const issue = (upload: Chunk["upload"]) =>
    Upload.issueAttachmentUploadUrl(upload).pipe(
      Effect.provideService(AssetSigner.AssetSigner, signer),
      Effect.mapError(unavailable),
    );

  const prepare = Effect.fn("PendingUploads.prepare")(function* (
    owner: string,
    upload: Chunk["upload"],
    origin?: string,
  ) {
    const result = yield* issue(upload);
    yield* owners.record(result.attachmentId, owner, { ...upload, type: upload.type ?? "image" });
    return origin === undefined
      ? result
      : { ...result, uploadUrl: `${origin}${result.relativeUrl}` };
  });

  const canSend = (owner: string, file: ChatAttachment, now: number) =>
    transfers.get(file.id)?.buffer === undefined && owners.matches(owner, file, now);

  const start = Effect.fn("PendingUploads.start")(function* (owner: string, input: Chunk) {
    if (input.offsetBytes !== 0) return yield* invalid("No active upload. Start at offsetBytes 0.");
    const { upload } = input;
    if (
      /[\\/:\p{Cc}]/u.test(upload.name) ||
      upload.name === "." ||
      upload.name === ".." ||
      !/^[\w.+-]+\/[\w.+-]+$/.test(upload.mimeType)
    ) {
      return yield* invalid("Supply a file name without a path and a valid media type.");
    }
    // Use the URL flow's limits, canonical name, generated id and stale-file sweep internally.
    const { relativeUrl } = yield* issue(upload);
    const claims = yield* Upload.validateAttachmentUploadToken(
      relativeUrl.slice(Upload.ATTACHMENT_UPLOAD_ROUTE_PREFIX.length + 1),
    ).pipe(Effect.provideService(AssetSigner.AssetSigner, signer));
    if (claims === null) return yield* unavailable();
    if (claims.name.length > 255) return yield* invalid("Use a shorter file name.");

    // No yield between the quota check and reservation, even across different owners.
    let count = 0;
    let total = upload.sizeBytes;
    let own = upload.sizeBytes;
    for (const entry of transfers.values()) {
      if (entry.owner === owner) count++;
      if (entry.buffer === undefined) continue;
      total += entry.buffer.length;
      if (entry.owner === owner) own += entry.buffer.length;
    }
    if (count >= MAX_ATTACHMENTS || own > PROVIDER_SEND_TURN_MAX_FILE_BYTES) {
      return yield* invalid(
        "Upload limit reached. Discard pending uploads or finish partial files first.",
      );
    }
    if (transfers.size >= 64 || total > 4 * PROVIDER_SEND_TURN_MAX_FILE_BYTES) {
      return yield* unavailable();
    }
    const transfer: Transfer = {
      owner,
      key: input.clientRequestId,
      claims,
      upload,
      sha256: input.sha256.toLowerCase(),
      received: 0,
      buffer: Buffer.alloc(upload.sizeBytes),
    };
    transfers.set(claims.attachmentId, transfer);
    yield* owners
      .record(claims.attachmentId, owner, {
        type: claims.type,
        name: claims.name,
        mimeType: claims.mimeType,
        sizeBytes: claims.sizeBytes,
        expiresAt: claims.expiresAt,
      })
      .pipe(Effect.uninterruptible);
    return transfer;
  });

  const accept = Effect.fn("PendingUploads.accept")(function* (owner: string, input: Chunk) {
    const { dataBase64, offsetBytes, upload } = input;
    const bytes = Buffer.from(dataBase64, "base64");
    if (
      bytes.length === 0 ||
      bytes.length > MAX_CHUNK_BYTES ||
      bytes.toString("base64") !== dataBase64
    ) {
      return yield* invalid("Use standard padded base64 for a non-empty block.");
    }
    const end = offsetBytes + bytes.length;
    if (end > upload.sizeBytes) return yield* invalid("Block exceeds the declared file size.");
    const transfer =
      Array.from(transfers.values()).find(
        (entry) => entry.owner === owner && entry.key === input.clientRequestId,
      ) ?? (yield* start(owner, input));
    const { claims, buffer, sha256 } = transfer;
    const { attachmentId, expiresAt, type, sizeBytes, name, mimeType } = claims;
    if (
      !owners.owns(attachmentId, owner) ||
      sha256 !== input.sha256.toLowerCase() ||
      type !== (upload.type ?? "image") ||
      transfer.upload.name !== upload.name ||
      mimeType !== upload.mimeType ||
      sizeBytes !== upload.sizeBytes
    ) {
      return yield* invalid("Use the same file metadata and SHA-256 for every block.");
    }

    if (offsetBytes < transfer.received) {
      const matches =
        end <= transfer.received &&
        (buffer === undefined
          ? yield* matchesPublishedBytes(attachmentId, offsetBytes, bytes)
          : bytes.equals(buffer.subarray(offsetBytes, end)));
      if (!matches) return yield* invalid("Retry a block with its original bytes and offset.");
    } else {
      if (offsetBytes !== transfer.received || buffer === undefined) {
        return yield* invalid(`Expected offsetBytes ${transfer.received}.`);
      }
      bytes.copy(buffer, offsetBytes);
      transfer.received = end;
    }

    const result = { attachmentId, nextOffsetBytes: transfer.received, expiresAt };
    if (transfer.received < sizeBytes) return { ...result, complete: false };
    if (buffer !== undefined) {
      const digest = yield* Digest.Digest;
      if ((yield* digest.digestHex(Digest.sha256, buffer)) !== sha256) {
        yield* remove(attachmentId);
        return yield* invalid("SHA-256 mismatch. Restart the upload at offsetBytes 0.");
      }
      const stored = yield* Upload.storeAttachmentUpload(claims, buffer);
      if (!stored.ok) return yield* unavailable();
      transfer.buffer = undefined;
    }
    return {
      ...result,
      complete: true,
      sha256,
      attachment: { type, id: attachmentId, name, mimeType, sizeBytes },
    };
  });

  const discard = Effect.fn("PendingUploads.discard")(function* (owner: string, id: string) {
    if (!owners.owns(id, owner)) {
      return yield* invalid("Only the caller that prepared a pending upload can discard it.");
    }
    yield* remove(id);
    return {};
  });

  return { withOwner, prepare, accept, canSend, discard };
});
