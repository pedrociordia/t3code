// oxlint-disable effecttsgo/node-builtin-import -- expected SHA-256 for the exact byte fixture
import { expect, it } from "@effect/vitest";
import { NodeFileSystem } from "@effect/platform-node";
import type { ChatAttachment } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as NodeCrypto from "node:crypto";
import { createAttachmentId, createPendingAttachmentId } from "../attachmentStore.ts";
import { deliverFiles, DeliveryRejected, selectFiles } from "./GrokBotDelivery.ts";

it.effect("only canonical files and this caller's uploads can leave the office", () =>
  Effect.gen(function* () {
    const file = {
      type: "file",
      name: "original.pdf",
      id: createAttachmentId("source", "pdf")!,
      mimeType: "application/pdf",
      sizeBytes: 7,
    } as const;
    const pending = { ...file, id: createPendingAttachmentId("pdf") };
    const forged = { ...file, name: "fake.mp4", mimeType: "video/mp4" };
    expect(yield* selectFiles([forged, pending], [file], (item) => item.id === pending.id)).toEqual(
      [file, pending],
    );
    for (const files of [
      [file],
      [pending],
      [pending, pending],
      [{ ...pending, name: "../test" }],
    ]) {
      expect(yield* Effect.isFailure(selectFiles(files, [], () => false))).toBe(true);
    }
    expect(
      yield* Effect.isFailure(selectFiles([{ ...pending, name: "../test" }], [], () => true)),
    ).toBe(true);
    for (const name of ["name:stream", ".", "..", "  ", "../a", "a\\b", "a\nfile"]) {
      expect(yield* Effect.isFailure(selectFiles([{ ...pending, name }], [], () => true))).toBe(
        true,
      );
    }
    expect(yield* Effect.isFailure(selectFiles([pending, pending], [], () => true))).toBe(true);
  }),
);

it.effect("a mixed delivery uses bounded blocks and an identical retry after a lost receipt", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const dir = yield* fs.realPath(yield* fs.makeTempDirectoryScoped());
      const sizes = [1, 393216, 393217, 812345, 5];
      const types = [
        "image/png",
        "video/mp4",
        "audio/wav",
        "application/pdf",
        "application/octet-stream",
      ];
      const bytes = sizes.map((n, i) => Buffer.alloc(n, i));
      const files: ChatAttachment[] = [];
      for (const [i, ext] of ["png", "mp4", "wav", "pdf", "bin"].entries()) {
        const id = createAttachmentId("worker", ext)!;
        yield* fs.writeFile(dir + "/" + id + "." + ext, bytes[i]!);
        files.push({
          type: i === 0 ? "image" : "file",
          name: "test." + ext,
          id,
          mimeType: types[i]!,
          sizeBytes: sizes[i]!,
        });
      }
      const id = "1b312012-55c0-4a63-9370-e1118e9663b7";
      const seen: Record<string, unknown>[] = [];
      const send = deliverFiles(
        { attachmentsDir: dir, threadId: "worker", message: "caption", clientRequestId: id, files },
        (p) => {
          seen.push(p);
          return Effect.succeed(
            p.op === "iniciar_envio" ? { id, ready: seen.length > 1 } : { ok: true },
          );
        },
      );
      expect(yield* send).toEqual({ id });
      expect(seen[0]).toEqual({
        op: "iniciar_envio",
        clientRequestId: id,
        threadId: "worker",
        message: "caption",
        files: files.map(({ name, mimeType, sizeBytes }, i) => ({
          name,
          mimeType,
          sizeBytes,
          sha256: NodeCrypto.createHash("sha256").update(bytes[i]!).digest("hex"),
        })),
      });
      for (const [i, raw] of bytes.entries()) {
        const parts = seen.filter((p) => p.file === i);
        expect(parts.map((p) => p.part)).toEqual(
          Array.from({ length: Math.ceil(raw.length / 393216) }, (_, k) => k),
        );
        expect(
          Buffer.concat(parts.map((p) => Buffer.from(String(p.data), "base64"))).equals(raw),
        ).toBe(true);
      }
      expect(seen.every((p) => JSON.stringify(p).length < 1000000)).toBe(true);
      expect(seen.at(-1)).toEqual({ op: "cerrar_envio", id });
      const count = seen.length;
      expect(yield* send).toEqual({ id });
      expect(seen).toHaveLength(count + 1);
      expect(seen.at(-1)).toEqual(seen[0]);
      for (const reason of ["limit", "invalid", "conflict"] as const) {
        const problem = yield* deliverFiles(
          {
            attachmentsDir: dir,
            threadId: "worker",
            message: "",
            clientRequestId: id,
            files: [files[0]!],
          },
          () => Effect.fail(new DeliveryRejected({ reason })),
        ).pipe(Effect.flip);
        expect(problem.code).toBe("invalid_request");
        expect(problem.message).not.toContain("retry the same");
      }
      yield* fs.remove(dir + "/" + files[0]!.id + ".png");
      yield* fs.symlink(dir + "/" + files[1]!.id + ".mp4", dir + "/" + files[0]!.id + ".png");
      expect(yield* Effect.isFailure(send)).toBe(true);
      expect(seen).toHaveLength(count + 1);
    }),
  ).pipe(Effect.provide(NodeFileSystem.layer)),
);
