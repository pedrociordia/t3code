import {
  type AccountRotationSettings,
  type ModelSelection,
  type ProjectId,
  isProviderAvailable,
  type ProviderInstanceId,
  resolveProjectProviderInstanceEnabled,
  type ServerProvider,
} from "@t3tools/contracts";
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
>;

function hasUsageData(limits: ServerProvider["usageLimits"]): boolean {
  return (
    limits !== undefined &&
    limits.windows.length > 0 &&
    limits.needsUsageAccess === undefined &&
    limits.unavailable === undefined
  );
}

/** Without live bars an account would read as 0% used and keep the thread. */
function canTakeTurn(candidate: AccountRotationCandidate): boolean {
  return (
    candidate.enabled &&
    candidate.installed &&
    isProviderAvailable(candidate) &&
    (candidate.status === "ready" || candidate.status === "warning") &&
    candidate.auth.status === "authenticated" &&
    hasUsageData(candidate.usageLimits)
  );
}

/** The most used live window that meters this model. */
function usedPercentForModel(
  provider: Pick<ServerProvider, "usageLimits">,
  model: string,
  nowMs: number,
): number {
  let used = 0;
  for (const window of provider.usageLimits?.windows ?? []) {
    if (window.modelIds !== undefined && !window.modelIds.includes(model)) continue;
    if (window.providerIds !== undefined && !window.providerIds.includes(model.split("/")[0] ?? ""))
      continue;
    const resetMs = window.resetsAt === undefined ? Number.NaN : Date.parse(window.resetsAt);
    if (Number.isFinite(resetMs) && resetMs <= nowMs) continue;
    used = Math.max(used, window.usedPercent);
  }
  return used;
}

/** The listed instance a turn should move to, or undefined to stay on the current one. */
export function accountRotationTarget(input: {
  readonly settings: AccountRotationSettings;
  readonly selection: ModelSelection;
  readonly candidates: ReadonlyArray<AccountRotationCandidate>;
  readonly nowMs: number;
  /** Accounts that just refused a turn; their bars can still read below the threshold. */
  readonly limited?: ReadonlySet<ProviderInstanceId>;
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
  const belowThreshold = (candidate: AccountRotationCandidate) =>
    usedPercentForModel(candidate, selection.model, nowMs) < settings.thresholdPercent;
  if (
    limited?.has(current.instanceId) !== true &&
    (!hasUsageData(current.usageLimits) || belowThreshold(current))
  ) {
    return undefined;
  }
  for (let step = 1; step < order.length; step += 1) {
    const candidate = byId.get(order[(start + step) % order.length]!);
    if (
      candidate !== undefined &&
      candidate.instanceId !== current.instanceId &&
      limited?.has(candidate.instanceId) !== true &&
      canTakeTurn(candidate) &&
      candidate.driver === current.driver &&
      candidate.continuation?.groupKey === groupKey &&
      belowThreshold(candidate)
    ) {
      return candidate.instanceId;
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
  }) => Effect.Effect<ModelSelection>;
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
        });
        return target === undefined ? selection : { ...selection, instanceId: target };
      }),
    });
  }),
);
