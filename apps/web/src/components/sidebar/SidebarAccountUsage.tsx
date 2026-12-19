import { useAtomValue } from "@effect/atom-react";
import { remainingPercent, usageLimitDisplayPercent } from "@t3tools/shared/usageLimits";
import { formatResetsIn, usageWindowLabel } from "@t3tools/shared/usageLimitsCopy";
import { useGT, useMessages } from "gt-react";

import { useHiddenNavigationEntries } from "../../hooks/useHiddenNavigationEntries";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings } from "../../hooks/useSettings";
import { environmentPresentations } from "../../state/presentation";
import { useSidebarMobile } from "../ui/sidebar";
import { limitTone, UsageRow } from "../usage/UsageRow";
import { sidebarAccountUsageRows } from "./SidebarAccountUsage.logic";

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
  const connected = new Map(
    [...presentations].filter(([, presentation]) => presentation.connection.phase === "connected"),
  );
  const rows = sidebarAccountUsageRows(connected, now);
  if (rows.length === 0) return null;
  const weekly =
    rows.some(({ primary }) => primary !== undefined) &&
    rows.every(({ primary }) => primary === undefined || primary.kind === "weekly");

  return (
    <section
      aria-label={weekly ? gt`Weekly usage by account` : gt`Usage limits`}
      className="grid max-h-[35dvh] grid-cols-[fit-content(50%)_minmax(2rem,1fr)_auto] gap-x-2.5 overflow-y-auto overscroll-contain text-xs"
    >
      {rows.map(({ key, label, windows, primary, left }) => {
        const fill = left === null ? null : usageLimitDisplayPercent(left, showUsed);
        const details = windows.map((window) => {
          const reset = formatResetsIn(window, now, m);
          const percent = percentText(remainingPercent(window));
          const value = reset ? `${percent} · ${reset}` : percent;
          return {
            window,
            value,
            text: gt`${{ label: usageWindowLabel(window, m) }}: ${{ value }}`,
          };
        });
        const unavailable = gt`Not reported`;
        const current = details.find(({ window }) => window === primary);
        return (
          <UsageRow
            key={key}
            label={primary && !weekly ? `${label} · ${usageWindowLabel(primary, m)}` : label}
            fill={fill}
            tone={left === null ? null : limitTone(left, false)}
            value={fill === null ? unavailable : `${fill}%`}
            ariaValue={current?.value ?? unavailable}
            description={details.filter((detail) => detail !== current).map(({ text }) => text)}
            tooltip={
              <>
                <span className="wrap-anywhere text-foreground">{label}</span>
                {details.length === 0 ? (
                  <span className="text-muted-foreground">{gt`No limits reported.`}</span>
                ) : null}
                {details.map(({ window, text }) => (
                  <span key={window.id} className="text-muted-foreground">
                    {text}
                  </span>
                ))}
              </>
            }
            tooltipSide="right"
            wrap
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
