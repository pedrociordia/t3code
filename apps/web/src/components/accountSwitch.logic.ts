import type {
  AccountRotationSettings,
  OrchestrationV2ThreadShell,
  ServerProvider,
} from "@t3tools/contracts";
import { fullestUsageWindow } from "@t3tools/shared/usageLimits";

type SwitchShell = Pick<
  OrchestrationV2ThreadShell,
  "providerInstanceId" | "modelSelection" | "lastErrorClass"
>;

export interface AccountSwitch {
  readonly from: ServerProvider;
  readonly to: ServerProvider;
  /** Null when the account refused the turn before its bars reached the threshold. */
  readonly usedPercent: number | null;
  /** When the account that filled up refills, if it says. */
  readonly refillsAtMs: number | null;
}

/**
 * The switch account rotation made between two sightings of a thread. The shell does not say who
 * moved it, so a switch counts only when rotation had a reason to make it.
 */
export function resolveAccountSwitch(input: {
  readonly prior: SwitchShell;
  readonly next: SwitchShell;
  readonly rotation: AccountRotationSettings;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly nowMs: number;
}): AccountSwitch | null {
  const { prior, next, rotation, providers, nowMs } = input;
  if (
    prior.providerInstanceId === next.providerInstanceId ||
    !rotation.enabled ||
    !rotation.instanceIds.includes(prior.providerInstanceId) ||
    !rotation.instanceIds.includes(next.providerInstanceId)
  )
    return null;
  const from = providers.find(({ instanceId }) => instanceId === prior.providerInstanceId);
  const to = providers.find(({ instanceId }) => instanceId === next.providerInstanceId);
  if (from === undefined || to === undefined) return null;
  const window = fullestUsageWindow(from.usageLimits, prior.modelSelection.model, nowMs);
  const full = window !== undefined && window.usedPercent >= rotation.thresholdPercent;
  if (!full && prior.lastErrorClass !== "usage_limit") return null;
  const refillsAtMs = Date.parse(window?.resetsAt ?? "");
  return {
    from,
    to,
    usedPercent: full ? Math.round(window.usedPercent) : null,
    refillsAtMs: Number.isFinite(refillsAtMs) ? refillsAtMs : null,
  };
}
