import { expect, it } from "@effect/vitest";
import {
  ATTACHMENT_UPLOAD_URL_TTL_MS,
  DEFAULT_OFFICE_DEPARTMENTS,
  EnvironmentId,
  EventId,
  ProviderDriverKind,
  ThreadId,
} from "@t3tools/contracts";
import { McpSchema, McpServer } from "effect/ai";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import * as McpToolkitSupport from "../../../../testkit/McpToolkitSupport.ts";
import * as AssetSigner from "../../../assets/AssetSigner.ts";
import { resolveAttachmentPath, resolveAttachmentPathById } from "../../../attachmentStore.ts";
import * as ServerConfig from "../../../config.ts";
import * as EventSink from "../../../orchestration-v2/EventSink.ts";
import { CodexProviderCapabilities } from "../../../orchestration-v2/Adapters/CodexAdapter.ts";
import * as ProviderAdapterRegistry from "../../../orchestration-v2/ProviderAdapterRegistry.ts";
import * as Threads from "../../../orchestration-v2/ThreadManagementService.ts";
import * as DocumentText from "../../../provider/DocumentText.ts";
import * as McpHttpServer from "../../McpHttpServer.ts";
import * as Invocation from "../../McpInvocationContext.ts";
import { idleThreadProjection, liveThreadShell } from "../../McpToolAccess.testkit.ts";

const threadId = ThreadId.make("attachments-target");
const target = liveThreadShell(threadId, { activeRunId: null });
const client = McpSchema.McpServerClient.of({
  clientId: 1,
  protocolVersion: "2025-06-18",
  clientCapabilities: {},
  clientInfo: { name: "test", version: "1" },
  initializePayload: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "test", version: "1" },
  },
  getClient: Effect.die("unused"),
});

const outside = (
  sessionId = "grok-test",
  access: Invocation.McpClientCaller["access"] = "full-access",
): Invocation.McpInvocationScope => ({
  environmentId: EnvironmentId.make("test"),
  requestNamespace: `client:${sessionId}`,
  thread: undefined,
  client: { sessionId, label: "Grok Bot", access },
  capabilities: new Set(["orchestration"]),
  issuedAt: 0,
});

const inside: Invocation.McpInvocationScope = {
  ...outside(),
  requestNamespace: "provider-test",
  thread: {
    threadId,
    providerSessionId: "provider-test",
    providerInstanceId: target.providerInstanceId,
  },
  client: undefined,
};

const layer = McpHttpServer.layerAttachmentToolkit.pipe(
  Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
  Layer.provide(Layer.merge(AssetSigner.layer, DocumentText.layer)),
  Layer.provideMerge(
    McpToolkitSupport.makeMcpTestBaseLayer({
      prefix: "mcp-attachment-test-",
      adapterRegistry: ProviderAdapterRegistry.layerSingle(
        McpToolkitSupport.makeScriptedProviderAdapter({
          instanceId: target.providerInstanceId,
          driver: ProviderDriverKind.make("codex"),
          model: target.modelSelection.model,
          cwd: "/synthetic",
          capabilities: CodexProviderCapabilities,
          turns: [],
        }),
      ),
    }),
  ),
);

const call = (name: string, args: Record<string, unknown>, scope = outside()) =>
  McpServer.McpServer.pipe(
    Effect.flatMap((server) => server.callTool({ name, arguments: args })),
    Effect.provideService(Invocation.McpInvocationContext, scope),
    Effect.provideService(McpSchema.McpServerClient, client),
  );

const upload = {
  type: "file",
  name: "sample.bin",
  mimeType: "application/octet-stream",
  sizeBytes: 4,
};
const bytes = Buffer.from([0, 1, 2, 255]);
const chunk = (args: Record<string, unknown>, scope = outside()) =>
  call("t3_attachment_upload_chunk", { upload, clientRequestId: "file-1", ...args }, scope);

const success = (result: McpSchema.CallToolResult) => {
  expect(result.isError, result.isError ? JSON.stringify(result.content).slice(0, 300) : "").toBe(
    false,
  );
  return result.structuredContent as Record<string, unknown>;
};
const failure = (result: McpSchema.CallToolResult, code: string) => {
  expect(result.isError).toBe(true);
  expect(result.content[0]).toMatchObject({ type: "text", text: expect.stringContaining(code) });
};

const seed = Effect.gen(function* () {
  const sink = yield* EventSink.EventSinkV2;
  yield* sink.write({
    events: [
      {
        id: EventId.make("seed-target"),
        type: "thread.created",
        threadId,
        occurredAt: target.createdAt,
        payload: idleThreadProjection(target).thread,
      },
    ],
  });
});

it.effect("uploads binary chunks within the queue budget and replays lost acknowledgements", () =>
  Effect.gen(function* () {
    const digest = yield* Digest.Digest;
    const files = yield* FileSystem.FileSystem;
    const { attachmentsDir } = yield* ServerConfig.ServerConfig;
    const block = Buffer.alloc(147_456, 0xfd);
    const data = Buffer.concat([block, bytes]);
    const metadata = {
      upload: { ...upload, sizeBytes: data.length },
      sha256: yield* digest.digestHex(Digest.sha256, data),
    };
    const first = { ...metadata, offsetBytes: 0, dataBase64: block.toString("base64") };
    const last = { ...metadata, offsetBytes: block.length, dataBase64: bytes.toString("base64") };
    const request = {
      metodo: "tools/call",
      params: {
        name: "t3_attachment_upload_chunk",
        arguments: { clientRequestId: "file-1", ...first },
      },
    };
    expect(Buffer.byteLength(JSON.stringify(request))).toBeLessThan(256_000);
    const start = success(yield* chunk(first));
    expect(start).toMatchObject({ complete: false, nextOffsetBytes: block.length });
    expect(start).not.toHaveProperty("uploadUrl");
    expect(start).not.toHaveProperty("relativeUrl");
    expect(success(yield* chunk(first))).toEqual(start);
    failure(yield* chunk(last, outside("another-session")), "invalid_request");
    failure(yield* chunk({ ...first, dataBase64: "AA==" }), "invalid_request");
    const [sent, retry] = yield* Effect.all([chunk(last), chunk(last)], { concurrency: 2 });
    const result = success(sent);
    expect(success(retry)).toEqual(result);
    expect(result).toMatchObject({
      complete: true,
      nextOffsetBytes: data.length,
      sha256: metadata.sha256,
      attachment: { ...metadata.upload, id: start.attachmentId },
    });
    const path = resolveAttachmentPathById({
      attachmentsDir,
      attachmentId: String(start.attachmentId),
    });
    expect(Buffer.from(yield* files.readFile(path!)).equals(data)).toBe(true);
    failure(yield* chunk({ ...last, dataBase64: "AQIDBA==" }), "invalid_request");
  }).pipe(Effect.provide(layer)),
);

it.effect(
  "refuses malformed, oversized, out-of-order, changed and corrupt uploads before publishing",
  () =>
    Effect.gen(function* () {
      const { attachmentsDir } = yield* ServerConfig.ServerConfig;
      const digest = yield* Digest.Digest;
      const sha256 = yield* digest.digestHex(Digest.sha256, bytes);
      const first = { offsetBytes: 0, dataBase64: "AAE=", sha256 };
      const anonymous = { ...outside(), client: undefined };
      failure(yield* chunk(first, anonymous), "capability_denied");
      failure(
        yield* call("t3_attachment_prepare_upload", { upload }, anonymous),
        "capability_denied",
      );
      failure(yield* chunk(first, outside("limited", "read-only")), "capability_denied");
      failure(yield* chunk(first, { ...outside(), capabilities: new Set() }), "capability_denied");
      for (const changes of [
        { name: "../file.bin" },
        { name: "work\\file.bin" },
        { mimeType: "not a media type" },
      ]) {
        failure(yield* chunk({ ...first, upload: { ...upload, ...changes } }), "invalid_request");
      }
      for (const dataBase64 of ["AAE=\n", "AAH=", "A===", "Ab_c", "AQIDBAU="]) {
        expect((yield* chunk({ ...first, dataBase64 })).isError).toBe(true);
      }
      const large = Buffer.alloc(147_457);
      for (const dataBase64 of ["", "AAE", large.toString("base64")]) {
        expect(
          yield* chunk({
            ...first,
            upload: { ...upload, sizeBytes: large.length + 1 },
            dataBase64,
          }).pipe(Effect.flip),
        ).toMatchObject({ _tag: "InvalidParams" });
      }
      const start = success(yield* chunk(first));
      const attachmentId = String(start.attachmentId);
      for (const changes of [
        { offsetBytes: 1 },
        { offsetBytes: 3 },
        { sha256: "f".repeat(64) },
        { upload: { ...upload, name: "changed.txt" } },
      ]) {
        failure(yield* chunk({ ...first, ...changes }), "invalid_request");
      }
      failure(yield* chunk({ ...first, offsetBytes: 2, dataBase64: "AwQ=" }), "SHA-256");
      expect(resolveAttachmentPathById({ attachmentsDir, attachmentId })).toBeNull();
      failure(yield* chunk({ ...first, offsetBytes: 2, dataBase64: "Av8=" }), "invalid_request");
    }).pipe(Effect.provide(layer)),
);

it.effect("expires completed chunk uploads and keeps the existing URL and unkeyed send flow", () =>
  Effect.gen(function* () {
    yield* seed;
    const digest = yield* Digest.Digest;
    const files = yield* FileSystem.FileSystem;
    const { attachmentsDir } = yield* ServerConfig.ServerConfig;
    const image = { ...upload, type: "image" as const, name: "photo.png", mimeType: "image/png" };
    const staged = success(
      yield* chunk({
        upload: image,
        offsetBytes: 0,
        dataBase64: bytes.toString("base64"),
        sha256: (yield* digest.digestHex(Digest.sha256, bytes)).toUpperCase(),
      }),
    );
    expect(staged.attachment).toEqual({ ...image, id: staged.attachmentId });
    const prepare = success(yield* call("t3_attachment_prepare_upload", { upload: image }));
    expect(prepare.relativeUrl).toEqual(expect.stringContaining("/api/attachments/upload/"));
    const file = { ...image, id: String(prepare.attachmentId) };
    const urlPath = resolveAttachmentPath({ attachmentsDir, attachment: file })!;
    yield* files.writeFile(urlPath, bytes);
    yield* TestClock.adjust(ATTACHMENT_UPLOAD_URL_TTL_MS + 1);
    const send = (attachment: unknown, scope = outside()) =>
      call("t3_thread_send_attachments", { threadId, attachments: [attachment] }, scope);
    // Sending checks the deadline under the owner lock even if the sweep is still running.
    failure(yield* send(staged.attachment), "invalid_request");
    expect(
      resolveAttachmentPathById({ attachmentsDir, attachmentId: String(staged.attachmentId) }),
    ).toBeNull();
    failure(yield* send(file, outside("other")), "invalid_request");
    failure(yield* send({ ...file, name: "different.png" }), "invalid_request");
    failure(yield* send({ ...file, mimeType: "image/jpeg" }), "invalid_request");
    const first = success(yield* send(file));
    const second = success(yield* send(file));
    expect(second.messageId).not.toEqual(first.messageId);
    success(yield* call("t3_attachment_discard", { attachmentId: file.id }));
    expect(yield* files.exists(urlPath)).toBe(false);
  }).pipe(Effect.provide(layer)),
);

it.effect(
  "bounds unfinished uploads per caller, frees them on discard and expires abandoned transfers",
  () =>
    Effect.gen(function* () {
      const digest = yield* Digest.Digest;
      const sha256 = yield* digest.digestHex(Digest.sha256, bytes);
      const start = { offsetBytes: 0, dataBase64: "AAE=", sha256 };
      const { attachmentId } = success(yield* chunk(start));
      failure(
        yield* chunk({
          ...start,
          upload: { ...upload, sizeBytes: 50 * 1024 * 1024 },
          clientRequestId: "too-much",
        }),
        "invalid_request",
      );
      for (let n = 2; n <= 8; n++)
        success(yield* chunk({ ...start, clientRequestId: `file-${n}` }));
      const ninth = { ...start, clientRequestId: "file-9" };
      failure(yield* chunk(ninth), "invalid_request");
      success(yield* chunk(ninth, outside("another-session")));
      failure(
        yield* call("t3_attachment_discard", { attachmentId }, outside("another-session")),
        "invalid_request",
      );
      success(yield* call("t3_attachment_discard", { attachmentId }));
      success(yield* chunk(ninth));
      yield* TestClock.adjust(ATTACHMENT_UPLOAD_URL_TTL_MS + 1);
      failure(yield* chunk({ ...ninth, offsetBytes: 2, dataBase64: "Av8=" }), "invalid_request");
      success(yield* chunk(start));
    }).pipe(Effect.provide(layer)),
);

it.effect(
  "retries an accepted send after discard without a second message and keeps caller permissions",
  () =>
    Effect.gen(function* () {
      yield* seed;
      const digest = yield* Digest.Digest;
      const sha256 = yield* digest.digestHex(Digest.sha256, bytes);
      failure(
        yield* chunk({ sha256, offsetBytes: 0, dataBase64: "AAE=" }, inside),
        "parent_not_active",
      );
      const partial = success(
        yield* chunk({
          sha256,
          offsetBytes: 0,
          dataBase64: "AAE=",
          clientRequestId: "partial",
        }),
      );
      failure(
        yield* call("t3_thread_send_attachments", {
          threadId,
          attachments: [{ ...upload, id: partial.attachmentId }],
          clientRequestId: "send-1",
        }),
        "invalid_request",
      );
      const { attachment, attachmentId } = success(
        yield* chunk({
          sha256,
          offsetBytes: 0,
          dataBase64: bytes.toString("base64"),
        }),
      );
      const send = (args: Record<string, unknown>, caller = outside()) =>
        call(
          "t3_thread_send_attachments",
          { attachments: [attachment], clientRequestId: "send-1", ...args },
          caller,
        );
      failure(
        yield* send({
          threadId,
          attachments: [{ ...upload, id: attachmentId, mimeType: "text/plain" }],
        }),
        "invalid_request",
      );
      failure(yield* send({}), "target_required");
      failure(yield* send({ threadId }, outside("other")), "invalid_request");
      failure(
        yield* send({ threadId }, outside("grok-test", "auto")),
        "runtime_mode_escalation_denied",
      );
      const [first, second] = yield* Effect.all([send({ threadId }), send({ threadId })], {
        concurrency: 2,
      });
      const receipt = success(first);
      expect(success(second)).toEqual(receipt);
      failure(yield* send({ threadId, message: "different payload" }), "invalid_request");
      failure(
        yield* send({
          threadId,
          attachments: [{ ...upload, id: attachmentId, name: "other.bin" }],
        }),
        "invalid_request",
      );
      failure(yield* send({}, inside), "invalid_request");
      success(yield* call("t3_attachment_discard", { attachmentId }));
      expect(success(yield* send({ threadId }))).toEqual(receipt);
      failure(yield* send({ threadId }, outside("grok-test", "read-only")), "capability_denied");
      failure(yield* send({ threadId }, outside("other")), "invalid_request");
      const threads = yield* Threads.ThreadManagementService;
      const { messages } = yield* threads.getThreadRecords(threadId, ["messages"]);
      expect(messages).toHaveLength(1);
      const owned = messages[0]!.attachments[0]!;
      expect(owned.id).not.toBe(attachmentId);
      const reused = success(yield* send({ attachments: [owned] }, inside));
      expect(reused.messageId).not.toBe(receipt.messageId);
      const staged = success(
        yield* chunk(
          {
            sha256,
            offsetBytes: 0,
            dataBase64: bytes.toString("base64"),
          },
          inside,
        ),
      );
      failure(
        yield* send({ threadId, attachments: [staged.attachment], clientRequestId: "send-2" }),
        "invalid_request",
      );
      const renewed = {
        ...inside,
        thread: { ...inside.thread!, providerSessionId: "renewed-provider" },
        requestNamespace: "renewed-provider",
      };
      const same = { attachments: [staged.attachment], clientRequestId: "send-2" };
      const stored = success(yield* send(same, inside));
      expect(success(yield* send(same, renewed))).toEqual(stored);
      failure(yield* send({ ...same, client: "changed" }, renewed), "invalid_request");
    }).pipe(Effect.provide(layer)),
);

it.effect.each([{ role: "director" as const }, { role: "worker" as const }])(
  "sends individual and mixed media to a $role exactly once per request",
  ({ role }) =>
    Effect.gen(function* () {
      const digest = yield* Digest.Digest;
      const fs = yield* FileSystem.FileSystem;
      const { attachmentsDir } = yield* ServerConfig.ServerConfig;
      const threads = yield* Threads.ThreadManagementService;
      const seat = { ...target, office: { role, departmentId: DEFAULT_OFFICE_DEPARTMENTS[0]!.id } };
      const sink = yield* EventSink.EventSinkV2;
      yield* sink.write({
        events: [
          {
            id: EventId.make("seed-" + role),
            type: "thread.created",
            threadId,
            occurredAt: target.createdAt,
            payload: idleThreadProjection(seat).thread,
          },
        ],
      });
      const fixtures = [
        ["png", "image/png"],
        ["mp4", "video/mp4"],
        ["wav", "audio/wav"],
        ["pdf", "application/pdf"],
        ["bin", "application/octet-stream"],
      ] as const;
      const staged: Array<{ attachment: unknown; bytes: Buffer }> = [];
      for (const [ext, mimeType] of fixtures) {
        const name = "test." + ext;
        const bytes = Buffer.alloc(ext === "bin" ? 147459 : 64, ext.charCodeAt(0));
        const sha256 = yield* digest.digestHex(Digest.sha256, bytes);
        const metadata = {
          type: ext === "png" ? "image" : "file",
          name,
          mimeType,
          sizeBytes: bytes.length,
        };
        for (let offsetBytes = 0; offsetBytes < bytes.length; offsetBytes += 147456) {
          const args = {
            clientRequestId: name,
            upload: metadata,
            offsetBytes,
            sha256,
            dataBase64: bytes.subarray(offsetBytes, offsetBytes + 147456).toString("base64"),
          };
          const receipt = success(yield* chunk(args));
          expect(success(yield* chunk(args))).toEqual(receipt);
          if (receipt.complete) staged.push({ attachment: receipt.attachment, bytes });
        }
      }
      expect(staged).toHaveLength(5);
      let count = 0;
      for (let round = 0; round < 2; round++) {
        for (const files of [...staged.map((f) => [f]), staged]) {
          const args = {
            clientRequestId: "send-" + ++count,
            threadId,
            message: "Round " + round,
            attachments: files.map((f) => f.attachment),
          };
          const receipt = success(yield* call("t3_thread_send_attachments", args));
          expect(success(yield* call("t3_thread_send_attachments", args))).toEqual(receipt);
          const { messages } = yield* threads.getThreadRecords(threadId, ["messages"]);
          expect(messages).toHaveLength(count);
          const message = messages.find((m) => m.id === receipt.messageId)!;
          expect(message.attachments).toHaveLength(files.length);
          for (const [i, attachment] of message.attachments.entries()) {
            const path = resolveAttachmentPath({ attachmentsDir, attachment })!;
            expect(Buffer.from(yield* fs.readFile(path)).equals(files[i]!.bytes)).toBe(true);
          }
        }
      }
    }).pipe(Effect.provide(layer)),
);
