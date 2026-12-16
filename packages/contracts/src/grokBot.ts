import * as Schema from "effect/Schema";

/** Why a link to Grok Bot is no longer being set up or used. */
export const GrokBotLinkEnd = Schema.Literals(["declined", "expired", "revoked", "unavailable"]);
export type GrokBotLinkEnd = typeof GrokBotLinkEnd.Type;

/**
 * This environment's link to Grok Bot, through the owner's PolarGate account.
 * The environment only makes outgoing requests, so nothing here is reachable
 * from the internet because of it.
 */
export const GrokBotLinkState = Schema.Union([
  Schema.Struct({
    status: Schema.Literal("disconnected"),
    ended: Schema.optionalKey(GrokBotLinkEnd),
  }),
  Schema.Struct({
    status: Schema.Literal("waiting"),
    /** The PolarGate page where the owner approves this environment. */
    approvalUrl: Schema.String,
  }),
  Schema.Struct({
    status: Schema.Literal("connected"),
    /** Whether PolarGate answered the last time this environment asked it for work. */
    reachable: Schema.Boolean,
  }),
]);
export type GrokBotLinkState = typeof GrokBotLinkState.Type;

export class GrokBotLinkError extends Schema.TaggedError<GrokBotLinkError>()("GrokBotLinkError", {
  reason: Schema.Literals(["unavailable", "busy", "storage"]),
  cause: Schema.optionalKey(Schema.Defect()),
}) {
  override get message(): string {
    switch (this.reason) {
      case "unavailable":
        return "Couldn't reach PolarGate. Try again.";
      case "busy":
        return "PolarGate received too many attempts. Wait a few minutes and try again.";
      case "storage":
        return "Couldn't change the saved Grok Bot link. Try again.";
    }
  }
}
