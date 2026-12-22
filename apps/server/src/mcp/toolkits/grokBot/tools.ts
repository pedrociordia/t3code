import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";
import * as ServerConfig from "../../../config.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import { McpAttachmentInput } from "../attachment/input.ts";

export const GrokBotToolkit = Toolkit.make(
  Tool.make("t3_grokbot_send", {
    description:
      "Store authorized attachments from this office thread or its pending uploads in the linked owner's private Grok Bot inbox. Retry unchanged with the same UUID. A receipt confirms storage, not display.",
    parameters: Schema.Struct({
      clientRequestId: Schema.String.check(Schema.isUUID()),
      message: Schema.optional(
        Schema.String.check(Schema.isMaxLength(12000), Schema.isPattern(/^[^\0]*$/)),
      ),
      attachments: Schema.Array(McpAttachmentInput).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(8),
      ),
    }),
    success: Schema.Struct({ id: Schema.String.check(Schema.isUUID()) }),
    failure: OrchestratorMcpFailure,
    failureMode: "return",
    dependencies: [
      McpInvocationContext.McpInvocationContext,
      ThreadManagementService.ThreadManagementService,
      ServerConfig.ServerConfig,
    ],
  })
    .annotate(Tool.Destructive, true)
    .annotate(Tool.OpenWorld, true)
    .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients),
);
