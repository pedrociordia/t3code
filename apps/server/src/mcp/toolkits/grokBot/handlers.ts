import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import * as PendingUploadOwners from "../../../assets/PendingUploadOwners.ts";
import * as ServerConfig from "../../../config.ts";
import * as GrokBotLink from "../../../peer/GrokBotLink.ts";
import { selectFiles, deliverFiles } from "../../../peer/GrokBotDelivery.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { assertNotLinked } from "../../linkOrigin.ts";
import { readThread } from "../../threadAccess.ts";
import { GrokBotToolkit } from "./tools.ts";

export const layer = McpToolAccess.toLayer(
  GrokBotToolkit,
  Effect.gen(function* () {
    const owners = yield* PendingUploadOwners.PendingUploadOwners;
    const link = yield* Effect.serviceOption(GrokBotLink.GrokBotLink);
    return {
      t3_grokbot_send: McpToolAccess.actsAsCaller((input) =>
        Effect.gen(function* () {
          const context = yield* readThread(undefined, ["messages"]);
          yield* assertNotLinked(context, "deliver files to Grok Bot");
          const { scope, caller, projection } = context;
          if (
            !caller?.office ||
            scope.thread?.subagent ||
            caller.interactionMode === "plan" ||
            caller.id !== projection.thread.id
          ) {
            return yield* new OrchestratorMcpFailure({
              code: "capability_denied",
              message: "An active office seat in execution mode is required.",
            });
          }
          const owner = McpInvocationContext.pendingUploadOwner(scope);
          const now = yield* Clock.currentTimeMillis;
          const files = yield* selectFiles(
            input.attachments,
            projection.messages.flatMap((m) => m.attachments),
            (file) => owners.matches(owner, file, now),
          );
          const offline = () =>
            new OrchestratorMcpFailure({
              code: "orchestration_error",
              message: "No active Grok Bot office link.",
            });
          if (Option.isNone(link)) return yield* offline();
          const channel = yield* link.value.deliveryChannel.pipe(Effect.mapError(offline));
          const { attachmentsDir } = yield* ServerConfig.ServerConfig;
          return yield* deliverFiles(
            {
              threadId: caller.id,
              clientRequestId: input.clientRequestId,
              message: input.message ?? "",
              files,
              attachmentsDir,
            },
            channel,
          );
        }),
      ),
    };
  }),
);
