import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { type EnvironmentId, GrokBotLinkError, type GrokBotLinkState } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { grokBotEnvironment } from "~/state/grokBot";
import { useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";
import { ensureLocalApi } from "../../localApi";
import { Button } from "../ui/button";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

const isGrokBotLinkError = Schema.is(GrokBotLinkError);

const openApproval = (approvalUrl: string) => ensureLocalApi().shell.openExternal(approvalUrl);

/** Links this environment to Grok Bot: one click here, and one on the PolarGate page it opens. */
export function GrokBotRow({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const setting = useSearchableSetting();
  const { data: link } = useEnvironmentQuery(
    grokBotEnvironment.state({ environmentId, input: {} }),
  );
  const canConnect = useAtomValue(grokBotEnvironment.connect.permissionAtom(environmentId));
  const connect = useAtomCommand(grokBotEnvironment.connect, { reportFailure: false });
  const disconnect = useAtomCommand(grokBotEnvironment.disconnect, { reportFailure: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const fail = (result: Parameters<typeof isAtomCommandInterrupted>[0]) => {
    if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return;
    const cause = squashAtomCommandFailure(result);
    const reason = isGrokBotLinkError(cause) ? cause.reason : "unavailable";
    setError(
      reason === "busy"
        ? gt`PolarGate received too many attempts. Wait a few minutes and try again.`
        : reason === "storage"
          ? gt`Couldn’t change the saved Grok Bot link. Try again.`
          : gt`Couldn’t reach PolarGate. Try again.`,
    );
  };

  const run = async (action: () => Promise<void>) => {
    setError("");
    setBusy(true);
    await action();
    setBusy(false);
  };

  const start = () =>
    run(async () => {
      const result = await connect({ environmentId, input: {} });
      if (result._tag === "Failure") return fail(result);
      // The row keeps a button to the same page for a browser that blocks this one.
      await openApproval(result.value.approvalUrl).catch(() => undefined);
    });

  const stop = () =>
    run(async () => {
      fail(await disconnect({ environmentId, input: {} }));
    });

  const ended = (state: GrokBotLinkState | null) => {
    if (state?.status !== "disconnected") return null;
    switch (state.ended) {
      case "declined":
        return gt`The connection was declined in PolarGate.`;
      case "expired":
        return gt`The approval expired. Connect again.`;
      case "revoked":
        return gt`Grok Bot’s access was revoked. Connect again to give it back.`;
      case "unavailable":
        return gt`Couldn’t reach PolarGate. Try again.`;
      case undefined:
        return null;
    }
  };
  const problem = error || ended(link);

  return (
    <SettingsRow
      {...setting("grok-bot")}
      description={gt`Grok Bot sees and runs everything in this environment, through your PolarGate account.`}
      status={
        <span role="status">
          {problem ? (
            <span className="text-destructive">{problem}</span>
          ) : link?.status === "waiting" ? (
            gt`Approve it in PolarGate to finish.`
          ) : link?.status === "connected" ? (
            link.reachable ? (
              gt`Connected`
            ) : (
              gt`Connected. Waiting for PolarGate to answer…`
            )
          ) : null}
        </span>
      }
      control={
        link === null ? null : link.status === "disconnected" ? (
          <Button size="sm" disabled={!canConnect || busy} onClick={() => void start()}>
            <T>Connect Grok Bot</T>
          </Button>
        ) : (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {link.status === "waiting" ? (
              <Button size="sm" onClick={() => void openApproval(link.approvalUrl)}>
                <T>Open PolarGate</T>
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              disabled={!canConnect || busy}
              onClick={() => void stop()}
            >
              {link.status === "waiting" ? <T>Cancel</T> : <T>Disconnect</T>}
            </Button>
          </div>
        )
      }
    />
  );
}
