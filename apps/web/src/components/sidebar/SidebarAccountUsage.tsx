import { useAtomValue } from "@effect/atom-react";
import { PROVIDER_DISPLAY_NAMES, type ServerProviderUsageWindow } from "@t3tools/contracts";
import {
  collectLimitAccounts,
  type LimitAccount,
  remainingPercent,
  usageLimitDisplayPercent,
} from "@t3tools/shared/usageLimits";
import { formatResetsIn, usageWindowLabel } from "@t3tools/shared/usageLimitsCopy";
import { useGT, useMessages } from "gt-react";

import { useHiddenNavigationEntries } from "../../hooks/useHiddenNavigationEntries";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings } from "../../hooks/useSettings";
import { environmentPresentations } from "../../state/presentation";
import { useSidebarMobile } from "../ui/sidebar";
import { limitTone, UsageRow } from "../usage/UsageRow";

function isGeneral(account: LimitAccount, window: ServerProviderUsageWindow): boolean {
  if (window.modelIds !== undefined || window.providerIds !== undefined) return false;
  // Claude also meters some models by the week; only seven_day is the account's own allowance.
  return account.driver !== "claudeAgent" || window.kind !== "weekly" || window.id === "seven_day";
}

/** A window past its reset has refilled, even before the next reading says so. */
function remainingNow(window: ServerProviderUsageWindow, now: number): number {
  const resetsAt = Date.parse(window.resetsAt ?? "");
  return resetsAt <= now ? 100 : remainingPercent(window);
}

/** The week's usage of every signed-in account, always in view above the sidebar's footer buttons. */
export function SidebarAccountUsage() {
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const [hiddenEntries] = useHiddenNavigationEntries();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const nowMinute = useNowMinute();
  const gt = useGT();
  const m = useMessages();
  if (hiddenEntries.includes("usage")) return null;

  const now = Date.parse(`${nowMinute}:00Z`);
  const percentText = (left: number) =>
    showUsed ? gt`${{ used: usageLimitDisplayPercent(left, true) }}% used` : gt`${{ left }}% left`;
  const rows = collectLimitAccounts(presentations).flatMap((account) => {
    const windows = account.limits.windows.filter((window) => isGeneral(account, window));
    const weekly = windows.find((window) => window.kind === "weekly");
    return weekly ? [{ account, windows, left: remainingNow(weekly, now) }] : [];
  });
  if (rows.length === 0) return null;

  return (
    <section
      aria-label={gt`Weekly usage by account`}
      className="grid grid-cols-[auto_minmax(3rem,1fr)_auto] gap-x-2.5 text-xs"
    >
      {rows.map(({ account, windows, left }) => {
        const label =
          account.displayName ??
          account.email ??
          PROVIDER_DISPLAY_NAMES[account.driver] ??
          account.driver;
        const details = windows.map((window) => {
          const reset = formatResetsIn(window, now, m);
          const reading = `${usageWindowLabel(window, m)}: ${percentText(remainingNow(window, now))}`;
          return reset ? `${reading} · ${reset}` : reading;
        });
        return (
          <UsageRow
            key={account.key}
            label={label}
            fill={usageLimitDisplayPercent(left, showUsed)}
            tone={limitTone(left, false)}
            value={`${usageLimitDisplayPercent(left, showUsed)}%`}
            ariaValue={percentText(left)}
            description={details}
            tooltip={
              <>
                <span className="text-foreground">{label}</span>
                {details.map((detail) => (
                  <span key={detail} className="text-muted-foreground">
                    {detail}
                  </span>
                ))}
              </>
            }
            tooltipSide="right"
            accent
            opensUsage
            onOpenUsage={() => {
              if (isMobile) setOpenMobile(false);
            }}
          />
        );
      })}
    </section>
  );
}
