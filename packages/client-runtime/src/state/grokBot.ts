import { WS_METHODS } from "@t3tools/contracts";
import type { Atom } from "effect/reactivity";

import type * as EnvironmentRegistry from "../connection/registry.ts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

export function createGrokBotEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry.EnvironmentRegistry | R, E>,
) {
  return {
    state: createEnvironmentRpcSubscriptionAtomFamily(runtime, {
      label: "environment-data:grok-bot:state",
      tag: WS_METHODS.grokBotSubscribe,
      idleTtlMs: 0,
    }),
    connect: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:grok-bot:connect",
      tag: WS_METHODS.grokBotConnect,
    }),
    disconnect: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:grok-bot:disconnect",
      tag: WS_METHODS.grokBotDisconnect,
    }),
  };
}
