import { createGrokBotEnvironmentAtoms } from "@t3tools/client-runtime/state/grokBot";

import { connectionAtomRuntime } from "../connection/runtime";

export const grokBotEnvironment = createGrokBotEnvironmentAtoms(connectionAtomRuntime);
