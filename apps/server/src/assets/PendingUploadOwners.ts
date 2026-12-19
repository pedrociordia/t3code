import { ATTACHMENT_UPLOAD_URL_TTL_MS, type ChatAttachment } from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

// The 24-hour sweep starts at upload completion, possibly one upload-URL lifetime after issue.
const OWNER_TTL_MS = 24 * 60 * 60 * 1000 + ATTACHMENT_UPLOAD_URL_TTL_MS;

type Metadata = Pick<ChatAttachment, "type" | "name" | "mimeType" | "sizeBytes"> & {
  readonly expiresAt?: number;
};

const make = Effect.sync(() => {
  const owners = new Map<
    string,
    { readonly owner: string; readonly issuedAt: number; readonly file: Metadata | undefined }
  >();
  return {
    record: Effect.fn("PendingUploadOwners.record")(function* (
      id: string,
      owner: string,
      file?: Metadata,
    ) {
      const now = yield* Clock.currentTimeMillis;
      for (const [expiredId, entry] of owners) {
        if (now - entry.issuedAt > OWNER_TTL_MS) owners.delete(expiredId);
      }
      owners.set(id, { owner, issuedAt: now, file });
    }),
    owns: (id: string, owner: string) => owners.get(id)?.owner === owner,
    matches: (owner: string, input: ChatAttachment, now: number) => {
      const entry = owners.get(input.id);
      const file = entry?.file;
      return (
        entry?.owner === owner &&
        file !== undefined &&
        (file.expiresAt === undefined || now < file.expiresAt) &&
        file.type === input.type &&
        file.name === input.name &&
        file.mimeType === input.mimeType &&
        file.sizeBytes === input.sizeBytes
      );
    },
    forget: (id: string) => Effect.sync(() => void owners.delete(id)),
  };
});

export class PendingUploadOwners extends Context.Service<
  PendingUploadOwners,
  Effect.Success<typeof make>
>()("t3/assets/PendingUploadOwners") {}

export const layer = Layer.effect(PendingUploadOwners, make);
