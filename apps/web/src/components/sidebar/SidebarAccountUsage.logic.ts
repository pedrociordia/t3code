import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import {
  isProviderAvailable,
  PROVIDER_DISPLAY_NAMES,
  type ServerSettings,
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
  return {
    driver,
    provider: PROVIDER_DISPLAY_NAMES[driver] ?? driver,
    windows,
    primary,
    left: primary ? remainingPercent(primary) : null,
  };
}

function accountMonograms(labels: readonly string[]) {
  const parts = labels.map((label) => {
    const words = label.toUpperCase().match(/[\p{L}\p{N}]+/gu) ?? [];
    const first = words.length > 1 ? (Array.from(words[0] ?? "")[0] ?? "") : "";
    const last = Array.from(words.at(-1) ?? "?");
    return { short: first + (last[0] ?? "?"), long: first + last.slice(0, 2).join("") };
  });
  const used = new Set<string>();
  return parts.map(({ short, long }) => {
    const initials = parts.some((other) => short === other.short && long !== other.long)
      ? long
      : short;
    let unique = initials;
    for (let n = 2; used.has(unique); n++) unique = short + n;
    used.add(unique);
    return unique;
  });
}

export function sidebarAccountUsageRows(presentations: LimitPresentations, now: number) {
  // A probe controls the meter, never membership of an explicitly configured account.
  const rows = [...presentations].flatMap(
    ([environmentId, { entry, connection, serverConfig }]) => {
      const configured: ServerSettings["providerInstances"] =
        serverConfig?.settings?.providerInstances ?? {};
      const online = !connection || connection.phase === "connected";
      const seen = new Set<string>();
      const identity = (id: string, label: string) => ({
        key: `${environmentId}:${id}`,
        label,
        qualifier: presentations.size > 1 ? `${entry.target.label} · ${id}` : id,
      });
      const accounts = (serverConfig?.providers ?? []).flatMap((provider) => {
        const id = provider.instanceId;
        const available =
          provider.enabled &&
          provider.installed &&
          isProviderAvailable(provider) &&
          provider.status !== "disabled" &&
          provider.status !== "error" &&
          provider.auth.status === "authenticated";
        if (seen.has(id) || (!available && !Object.hasOwn(configured, id))) return [];
        seen.add(id);
        const label =
          configured[id]?.displayName?.trim() ||
          provider.displayName?.trim() ||
          provider.auth.email ||
          resolveProviderInstanceDisplayName(provider);
        return [
          {
            ...identity(id, label),
            ...reading(
              provider.driver,
              online && available ? provider.usageLimits : undefined,
              now,
            ),
          },
        ];
      });
      for (const [id, instance] of Object.entries(configured)) {
        if (!seen.has(id))
          accounts.push({
            ...identity(id, instance.displayName?.trim() || id),
            ...reading(instance.driver, undefined, now),
          });
      }
      return accounts;
    },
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
  const initials = accountMonograms(rows.map((row) => row.label));
  return rows.map(({ label, qualifier, ...row }, index) => ({
    initials: initials[index],
    ...row,
    label: counts.get(label) === 1 ? label : `${label} · ${qualifier}`,
  }));
}
