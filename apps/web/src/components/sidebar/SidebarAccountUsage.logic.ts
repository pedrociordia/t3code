import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import {
  isProviderAvailable,
  PROVIDER_DISPLAY_NAMES,
  type ServerProvider,
  type ServerProviderUsageLimits,
  type ServerProviderUsageWindow,
} from "@t3tools/contracts";
import {
  collectLimitAccounts,
  type LimitPresentations,
  remainingPercent,
} from "@t3tools/shared/usageLimits";

function isGeneral(driver: ServerProvider["driver"], window: ServerProviderUsageWindow): boolean {
  if (window.modelIds !== undefined || window.providerIds !== undefined) return false;
  // Claude also meters some models by the week; only seven_day is the account's own allowance.
  return driver !== "claudeAgent" || window.kind !== "weekly" || window.id === "seven_day";
}

function reading(
  driver: ServerProvider["driver"],
  limits: ServerProviderUsageLimits | undefined,
  now: number,
) {
  const windows =
    !limits || limits.unavailable || limits.needsUsageAccess
      ? []
      : limits.windows.filter(
          (window) =>
            isGeneral(driver, window) &&
            (window.resetsAt === undefined || Date.parse(window.resetsAt) > now),
        );
  const primary = windows.find((window) => window.kind === "weekly") ?? windows[0];
  return { windows, primary, left: primary ? remainingPercent(primary) : null };
}

export function sidebarAccountUsageRows(presentations: LimitPresentations, now: number) {
  // Usage pools logins across machines and instances. The sidebar lists the instances themselves.
  const rows = [...presentations].flatMap(([environmentId, { entry, serverConfig }]) =>
    (serverConfig?.providers ?? [])
      .filter(
        (provider) =>
          provider.enabled &&
          provider.installed &&
          isProviderAvailable(provider) &&
          provider.status !== "disabled" &&
          provider.status !== "error" &&
          provider.auth.status === "authenticated",
      )
      .map((provider) => ({
        key: `${environmentId}:${provider.instanceId}`,
        label:
          provider.displayName?.trim() ||
          provider.auth.email ||
          resolveProviderInstanceDisplayName(provider),
        qualifier:
          presentations.size > 1
            ? `${entry.target.label} · ${provider.instanceId}`
            : provider.instanceId,
        ...reading(provider.driver, provider.usageLimits, now),
      })),
  );

  if (
    [...presentations.values()].some(({ serverConfig }) => serverConfig?.usageLimitSources?.length)
  ) {
    for (const account of collectLimitAccounts(presentations)) {
      if (!account.sourceLabel) continue;
      rows.push({
        key: `hub:${account.key}`,
        label:
          account.displayName ??
          account.email ??
          PROVIDER_DISPLAY_NAMES[account.driver] ??
          account.driver,
        qualifier: account.sourceLabel,
        ...reading(account.driver, account.limits, now),
      });
    }
  }

  const counts = new Map<string, number>();
  for (const { label } of rows) counts.set(label, (counts.get(label) ?? 0) + 1);
  return rows.map(({ label, qualifier, ...row }) => ({
    ...row,
    label: counts.get(label) === 1 ? label : `${label} · ${qualifier}`,
  }));
}
