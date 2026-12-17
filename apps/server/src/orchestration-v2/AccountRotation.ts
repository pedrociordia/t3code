import {
  type AccountRotationSettings,
  type ModelSelection,
  type ProjectId,
  isProviderAvailable,
  type ProviderInstanceId,
  resolveProjectProviderInstanceEnabled,
  type ServerProvider,
} from "@t3tools/contracts";
import { fullestUsageWindow } from "@t3tools/shared/usageLimits";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as ProviderInstanceRegistry from "../provider/ProviderInstanceRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";

export type AccountRotationCandidate = Pick<
  ServerProvider,
  | "instanceId"
  | "driver"
  | "enabled"
  | "installed"
  | "availability"
  | "status"
  | "auth"
  | "continuation"
  | "usageLimits"
> &
  Partial<Pick<ServerProvider, "models" | "modelsRetained">>;

// Two refresh intervals. A missed probe must not turn old bars into available capacity.
const CODEX_MAX_AGE_MS = 120_000;

function measuredUsage(candidate: AccountRotationCandidate, model: string, now: number) {
  const limits = candidate.usageLimits;
  if (!limits || limits.needsUsageAccess !== undefined || limits.unavailable !== undefined)
    return undefined;
  if (candidate.driver === "codex") {
    const age = now - Date.parse(limits.checkedAt);
    if (
      !Number.isFinite(age) ||
      age < 0 ||
      age > CODEX_MAX_AGE_MS ||
      candidate.auth.subscriptionSharing ||
      candidate.auth.type !== "chatgpt" ||
      candidate.auth.status !== "authenticated" ||
      !candidate.auth.email?.trim()
    )
      return undefined;
    // The pair of plan meters must both apply. A monthly credit cap is not a plan window.
    for (const id of ["primary", "secondary"]) {
      const meter = limits.windows.find((w) => w.id === id);
      if (
        !meter ||
        meter.kind !== (id === "primary" ? "session" : "weekly") ||
        !meter.resetsAt ||
        !(Date.parse(meter.resetsAt) > now) ||
        !Number.isFinite(meter.usedPercent) ||
        meter.usedPercent < 0 ||
        !fullestUsageWindow({ ...limits, windows: [meter] }, model, now)
      )
        return undefined;
    }
  }
  const percent = fullestUsageWindow(limits, model, now)?.usedPercent;
  return percent !== undefined && Number.isFinite(percent) && percent >= 0 ? percent : undefined;
}

function canTakeTurn(
  candidate: AccountRotationCandidate,
  current: AccountRotationCandidate,
  model: string,
): boolean {
  if (
    candidate.driver === "codex" &&
    (candidate.auth.email?.trim().toLowerCase() === current.auth.email?.trim().toLowerCase() ||
      candidate.modelsRetained ||
      !candidate.models?.some(
        (m) => !m.isCustom && (m.slug === model || m.aliases?.includes(model)),
      ))
  )
    return false;
  return (
    candidate.enabled &&
    candidate.installed &&
    isProviderAvailable(candidate) &&
    (candidate.status === "ready" || candidate.status === "warning") &&
    candidate.auth.status === "authenticated"
  );
}

/** The listed instance a turn should move to, or undefined to stay on the current one. */
export function accountRotationTarget(input: {
  readonly settings: AccountRotationSettings;
  readonly selection: ModelSelection;
  readonly candidates: ReadonlyArray<AccountRotationCandidate>;
  readonly nowMs: number;
  /** Accounts that just refused a turn; their bars can still read below the threshold. */
  readonly limited?: ReadonlySet<ProviderInstanceId>;
  readonly busy?: "pending" | "running";
}): ProviderInstanceId | undefined {
  const { settings, selection, nowMs, limited } = input;
  if (!settings.enabled) return undefined;
  const order = settings.instanceIds;
  const start = order.indexOf(selection.instanceId);
  if (start === -1) return undefined;
  const byId = new Map(input.candidates.map((candidate) => [candidate.instanceId, candidate]));
  const current = byId.get(selection.instanceId);
  const groupKey = current?.continuation?.groupKey;
  if (current === undefined || groupKey === undefined) return undefined;
  const used = measuredUsage(current, selection.model, nowMs);
  // Never replay a refused Codex action, or move past a hard provider limit.
  if (
    current.driver === "codex" &&
    (input.busy !== undefined || limited !== undefined || used === undefined || used >= 100)
  )
    return undefined;
  if (!limited?.has(current.instanceId) && (used === undefined || used < settings.thresholdPercent))
    return undefined;
  for (let step = 1; step < order.length; step += 1) {
    const candidate = byId.get(order[(start + step) % order.length]!);
    if (
      candidate !== undefined &&
      candidate.instanceId !== current.instanceId &&
      limited?.has(candidate.instanceId) !== true &&
      canTakeTurn(candidate, current, selection.model) &&
      candidate.driver === current.driver &&
      candidate.continuation?.groupKey === groupKey
    ) {
      const usage = measuredUsage(candidate, selection.model, nowMs);
      if (usage !== undefined && usage < settings.thresholdPercent) return candidate.instanceId;
    }
  }
  return undefined;
}

export interface AccountRotationShape {
  /** The selection a turn starting now runs on: the given one, or the next listed account. */
  readonly selectionForTurn: (input: {
    readonly selection: ModelSelection;
    readonly projectId: ProjectId;
    readonly limited?: ReadonlySet<ProviderInstanceId>;
    readonly busy?: "pending" | "running";
  }) => Effect.Effect<ModelSelection>;
  /** Reads an account's usage again; a failed read leaves its last bars. */
  readonly refreshUsage: (instanceId: ProviderInstanceId) => Effect.Effect<void>;
}

export class AccountRotation extends Context.Service<AccountRotation, AccountRotationShape>()(
  "t3/orchestration-v2/AccountRotation",
) {}

export const layer = Layer.effect(
  AccountRotation,
  Effect.gen(function* () {
    const serverSettings = yield* ServerSettings.ServerSettingsService;
    const instances = yield* ProviderInstanceRegistry.ProviderInstanceRegistry;
    return AccountRotation.of({
      selectionForTurn: Effect.fn("AccountRotation.selectionForTurn")(function* ({
        selection,
        projectId,
        limited,
        busy,
      }) {
        const settings = yield* serverSettings.getSettings.pipe(
          Effect.orElseSucceed(() => undefined),
        );
        const rotation = settings?.accountRotation;
        if (
          settings === undefined ||
          rotation === undefined ||
          !rotation.enabled ||
          !rotation.instanceIds.includes(selection.instanceId)
        ) {
          return selection;
        }
        const candidates = yield* Effect.forEach(rotation.instanceIds, (instanceId) =>
          instances
            .getInstance(instanceId)
            .pipe(
              Effect.flatMap((instance) =>
                instance === undefined ||
                (instanceId !== selection.instanceId &&
                  !resolveProjectProviderInstanceEnabled(settings, projectId, instanceId))
                  ? Effect.succeed([])
                  : Effect.map(instance.snapshot.getSnapshot, (snapshot) => [snapshot]),
              ),
            ),
        );
        const target = accountRotationTarget({
          settings: rotation,
          selection,
          candidates: candidates.flat(),
          nowMs: DateTime.toEpochMillis(yield* DateTime.now),
          ...(limited === undefined ? {} : { limited }),
          ...(busy ? { busy } : {}),
        });
        return target === undefined ? selection : { ...selection, instanceId: target };
      }),
      refreshUsage: Effect.fn("AccountRotation.refreshUsage")(function* (instanceId) {
        const instance = yield* instances.getInstance(instanceId);
        yield* (instance?.snapshot.refreshUsage?.() ?? Effect.void).pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("orchestration-v2.account-rotation.refresh-failed", {
              instanceId,
              cause,
            }),
          ),
        );
      }),
    });
  }),
);
