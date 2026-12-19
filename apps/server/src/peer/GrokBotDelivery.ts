// oxlint-disable effecttsgo/node-builtin-import -- incremental file digest without buffering a whole delivery
import * as NodeCrypto from "node:crypto";
import {
  type ChatAttachment,
  type GrokBotLinkError,
  OrchestratorMcpFailure,
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { openMediaFile, type OpenMediaFile } from "../assets/MediaFile.ts";
import { resolveAttachmentPath } from "../attachmentStore.ts";
import { attachmentIsPendingUpload } from "../orchestration-v2/AttachmentClaims.ts";

export class DeliveryRejected extends Schema.TaggedError<DeliveryRejected>()("DeliveryRejected", {
  reason: Schema.Literals(["invalid", "limit", "conflict"]),
}) {}

export type DeliveryChannel = (
  payload: Record<string, unknown> & {
    readonly op: "iniciar_envio" | "bloque_envio" | "cerrar_envio";
  },
) => Effect.Effect<unknown, GrokBotLinkError | DeliveryRejected>;

const PART_BYTES = 384 * 1024;
const Started = Schema.Struct({ id: Schema.String.check(Schema.isUUID()), ready: Schema.Boolean });
const Ack = Schema.Struct({ ok: Schema.Literal(true) });
const invalid = () =>
  new OrchestratorMcpFailure({
    code: "invalid_request",
    message:
      "Use distinct available files from this thread or your own uploads, up to 50 MiB each and 100 MiB total.",
  });
const isRejected = Schema.is(DeliveryRejected);
const interrupted = (error: unknown) =>
  isRejected(error)
    ? new OrchestratorMcpFailure({
        code: "invalid_request",
        message:
          error.reason === "conflict"
            ? "Delivery conflicts with earlier bytes or metadata. Check the original request before sending again."
            : error.reason === "limit"
              ? "Office storage limit reached. Wait for older deliveries to expire."
              : "Check the file metadata and message before sending again.",
      })
    : new OrchestratorMcpFailure({
        code: "orchestration_error",
        message:
          "Delivery not confirmed. Check the office link and retry the same files with the same clientRequestId.",
      });

export const selectFiles = Effect.fn("GrokBotDelivery.selectFiles")(function* (
  requested: ReadonlyArray<ChatAttachment>,
  stored: ReadonlyArray<ChatAttachment>,
  ownsUpload: (file: ChatAttachment) => boolean,
) {
  const canonical = new Map(stored.map((file) => [file.id, file]));
  const ids = new Set<string>();
  let total = 0;
  const files: ChatAttachment[] = [];
  for (const item of requested) {
    const file = attachmentIsPendingUpload(item)
      ? ownsUpload(item)
        ? item
        : undefined
      : canonical.get(item.id);
    if (
      !file ||
      ids.has(file.id) ||
      !/^[a-z0-9_-]+$/i.test(file.id) ||
      /[/\\:\p{Cc}]/u.test(file.name) ||
      !file.name.trim() ||
      file.name.trim() === "." ||
      file.name.trim() === ".." ||
      !/^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/i.test(
        file.mimeType,
      ) ||
      file.sizeBytes < 1 ||
      file.sizeBytes > PROVIDER_SEND_TURN_MAX_FILE_BYTES ||
      ("fullSizeBytes" in file &&
        file.fullSizeBytes !== undefined &&
        file.fullSizeBytes !== file.sizeBytes)
    )
      return yield* invalid();
    ids.add(file.id);
    total += file.sizeBytes;
    files.push(file);
  }
  if (!files.length || files.length > 8 || total > 100 * 1024 * 1024) return yield* invalid();
  return files;
});

const readPart = (source: OpenMediaFile, offset: number, size: number) =>
  Effect.tryPromise({
    try: async () => {
      const bytes = Buffer.alloc(Math.min(PART_BYTES, size - offset));
      let n = 0;
      while (n < bytes.length) {
        const { bytesRead } = await source.handle.read(bytes, n, bytes.length - n, offset + n);
        if (!bytesRead) throw new Error("File changed during delivery");
        n += bytesRead;
      }
      return bytes;
    },
    catch: invalid,
  });

/** Keep the validated descriptors until the receipt. The portal also hashes before publishing. */
export const deliverFiles = Effect.fn("GrokBotDelivery.deliverFiles")(function* (
  input: {
    readonly threadId: string;
    readonly attachmentsDir: string;
    readonly clientRequestId: string;
    readonly message: string;
    readonly files: ReadonlyArray<ChatAttachment>;
  },
  post: DeliveryChannel,
) {
  const { threadId, clientRequestId, message, attachmentsDir } = input;
  const sources = yield* Effect.forEach(input.files, (attachment) =>
    Effect.gen(function* () {
      const path = resolveAttachmentPath({ attachmentsDir, attachment });
      if (path === null) return yield* invalid();
      const source = yield* openMediaFile(path).pipe(Effect.mapError(invalid));
      const { sizeBytes, name, mimeType } = attachment;
      if (!source || source.info.size !== BigInt(sizeBytes) || source.info.nlink !== 1n)
        return yield* invalid();
      const hash = NodeCrypto.createHash("sha256");
      for (let offset = 0; offset < sizeBytes; offset += PART_BYTES) {
        hash.update(yield* readPart(source, offset, sizeBytes));
      }
      return { source, meta: { name, mimeType, sizeBytes, sha256: hash.digest("hex") } };
    }),
  );
  const files = sources.map((s) => s.meta);
  const started = yield* post({
    op: "iniciar_envio",
    threadId,
    clientRequestId,
    message,
    files,
  }).pipe(Effect.flatMap(Schema.decodeUnknownEffect(Started)), Effect.mapError(interrupted));
  const { id } = started;
  if (!started.ready) {
    const ack = (payload: Parameters<DeliveryChannel>[0]) =>
      post(payload).pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(Ack)),
        Effect.mapError(interrupted),
      );
    for (const [file, { source, meta }] of sources.entries()) {
      for (let offset = 0; offset < meta.sizeBytes; offset += PART_BYTES) {
        const data = (yield* readPart(source, offset, meta.sizeBytes)).toString("base64");
        yield* ack({ op: "bloque_envio", id, file, part: offset / PART_BYTES, data });
      }
    }
    yield* ack({ op: "cerrar_envio", id });
  }
  return { id };
}, Effect.scoped);
