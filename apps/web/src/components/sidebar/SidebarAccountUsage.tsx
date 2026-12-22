import { useAtomValue } from "@effect/atom-react";
import { remainingPercent, usageLimitDisplayPercent } from "@t3tools/shared/usageLimits";
import { formatResetsIn, usageWindowLabel } from "@t3tools/shared/usageLimitsCopy";
import { useGT, useMessages } from "gt-react";
import { useEffect, useId, useRef, useState } from "react";

import { useHiddenNavigationEntries } from "../../hooks/useHiddenNavigationEntries";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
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
  if (hiddenEntries.includes("usage")) return null;
  return (
    <AccountUsageList
      presentations={presentations}
      now={Date.parse(`${nowMinute}:00Z`)}
      showUsed={showUsed}
      onOpenUsage={() => {
        if (isMobile) setOpenMobile(false);
      }}
    />
  );
}

export function AccountUsageList({
  presentations,
  now,
  showUsed,
  onOpenUsage,
}: {
  readonly presentations: Parameters<typeof sidebarAccountUsageRows>[0];
  readonly now: number;
  readonly showUsed: boolean;
  readonly onOpenUsage: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const percentText = (left: number) =>
    showUsed ? gt`${{ used: usageLimitDisplayPercent(left, true) }}% used` : gt`${{ left }}% left`;
  const rows = sidebarAccountUsageRows(presentations, now).map((row) => ({
    ...row,
    fill: row.left === null ? null : usageLimitDisplayPercent(row.left, showUsed),
    tone: row.left === null ? null : limitTone(row.left, false),
  }));
  const [expanded, setExpanded] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep the dismissal timer running only while the open list has neither a pointer nor keyboard focus
  useEffect(() => {
    if (!expanded || hovered || keyboardFocus) return;
    const timeout = window.setTimeout(() => setExpanded(false), 3_000);
    return () => window.clearTimeout(timeout);
  }, [expanded, hovered, keyboardFocus]);
  if (rows.length === 0) return null;
  const weekly =
    rows.some(({ primary }) => primary !== undefined) &&
    rows.every(({ primary }) => primary === undefined || primary.kind === "weekly");

  const title = weekly ? gt`Weekly usage by account` : gt`Usage limits`;
  const unavailable = gt`Not reported`;
  return (
    <section
      aria-label={title}
      className="flex min-w-0 flex-col-reverse gap-1"
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setHovered(true);
      }}
      onPointerLeave={() => setHovered(false)}
      onFocus={(event) => setKeyboardFocus(event.target.matches(":focus-visible"))}
      onBlur={() => setKeyboardFocus(false)}
      onKeyDownCapture={(event) => {
        if (expanded && event.key === "Escape") {
          event.stopPropagation();
          setExpanded(false);
          trigger.current?.focus();
        }
      }}
    >
      <div className="overflow-x-auto overscroll-contain">
        <button
          type="button"
          ref={trigger}
          aria-expanded={expanded}
          aria-controls={expanded ? panelId : undefined}
          aria-label={title}
          aria-description={rows
            .map(
              ({ label, left }) => `${label}: ${left === null ? unavailable : percentText(left)}`,
            )
            .join(". ")}
          onClick={() => setExpanded(!expanded)}
          className="grid min-h-11 w-full cursor-pointer auto-cols-[minmax(2rem,1fr)] grid-flow-col items-center gap-0.5 rounded-lg py-1 hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {rows.map(({ key, initials, fill, tone }) => (
            <span key={key} aria-hidden="true" className="grid justify-items-center gap-0.5">
              <svg
                viewBox="0 0 40 40"
                className="w-full max-w-10 overflow-visible"
                fill="none"
                strokeWidth="2.5"
              >
                <circle
                  cx="20"
                  cy="20"
                  r="18"
                  className="stroke-muted-foreground/25"
                  strokeDasharray={fill === null ? "3 3" : undefined}
                />
                {fill !== null && fill > 0 ? (
                  <circle
                    cx="20"
                    cy="20"
                    r="18"
                    pathLength="100"
                    strokeDasharray="100"
                    strokeDashoffset={100 - fill}
                    strokeLinecap="round"
                    transform="rotate(-90 20 20)"
                    className={cn(
                      "transition-[stroke-dashoffset] duration-300 motion-reduce:transition-none forced-colors:stroke-current",
                      tone === "error"
                        ? "stroke-error"
                        : tone === "warning"
                          ? "stroke-warning"
                          : "stroke-info",
                    )}
                  />
                ) : null}
                <text
                  x="20"
                  y="20"
                  dy=".35em"
                  textAnchor="middle"
                  className="fill-foreground text-2xs font-medium tabular-nums"
                >
                  {fill === null ? "–" : `${fill}%`}
                </text>
              </svg>
              <span className="text-3xs font-medium leading-none text-muted-foreground">
                {initials}
              </span>
            </span>
          ))}
        </button>
      </div>
      {expanded ? (
        <div
          id={panelId}
          className="grid max-h-[35dvh] grid-cols-[fit-content(50%)_minmax(2rem,1fr)_auto] gap-x-2.5 overflow-y-auto overscroll-contain text-xs"
        >
          {rows.map(({ key, label, windows, primary, fill, tone }) => {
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
            const current = details.find(({ window }) => window === primary);
            return (
              <UsageRow
                key={key}
                label={primary && !weekly ? `${label} · ${usageWindowLabel(primary, m)}` : label}
                fill={fill}
                tone={tone}
                value={fill === null ? unavailable : `${fill}%`}
                countdown={primary ? formatResetsIn(primary, now, m, "refill") : null}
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
                onOpenUsage={onOpenUsage}
              />
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
