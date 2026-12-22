import { useAtomValue } from "@effect/atom-react";
import { remainingPercent, usageLimitDisplayPercent } from "@t3tools/shared/usageLimits";
import { formatResetsIn, usageWindowLabel } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { useEffect, useRef, useState } from "react";

import { useHiddenNavigationEntries } from "../../hooks/useHiddenNavigationEntries";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { environmentPresentations } from "../../state/presentation";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { useSidebarMobile } from "../ui/sidebar";
import { limitTone, openUsageLimits } from "../usage/UsageRow";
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
    // Names such as "Codex Studio" already say whose account it is.
    spokenLabel: row.label.toLowerCase().includes(row.provider.toLowerCase())
      ? row.label
      : `${row.provider} · ${row.label}`,
    fill: row.left === null ? null : usageLimitDisplayPercent(row.left, showUsed),
    tone: row.left === null ? null : limitTone(row.left, false),
  }));
  const [openKey, setOpenKey] = useState<string | null>(null);
  // Keeps the last account's details on screen while they fade out.
  const [detailKey, setDetailKey] = useState<string | null>(null);
  const [hovered, setHovered] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const openButton = useRef<HTMLButtonElement>(null);
  const expanded = rows.some(({ key }) => key === openKey);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep the dismissal timer running only while the open account has neither a pointer nor keyboard focus
  useEffect(() => {
    if (!expanded || hovered || keyboardFocus) return;
    const timeout = window.setTimeout(() => setOpenKey(null), 3_000);
    return () => window.clearTimeout(timeout);
  }, [expanded, hovered, keyboardFocus]);
  if (rows.length === 0) return null;

  const unavailable = gt`Not reported`;
  const detail = rows.find(({ key }) => key === detailKey);
  // The shares always add up to the number of accounts, so the open circle keeps its size as it slides.
  const openShare = Math.min(1, rows.length / 5);
  const motion = "duration-300 ease-drawer motion-reduce:transition-none";
  return (
    <section
      aria-label={gt`Usage limits`}
      className={cn(
        "@container flex min-h-11 min-w-0 py-1",
        !expanded && "overflow-x-auto overscroll-contain",
      )}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setHovered(true);
      }}
      onPointerLeave={() => setHovered(false)}
      onFocus={(event) => setKeyboardFocus(event.target.matches(":focus-visible"))}
      onBlur={() => setKeyboardFocus(false)}
      onKeyDownCapture={(event) => {
        if (expanded && event.key === "Escape") {
          event.stopPropagation();
          setOpenKey(null);
          openButton.current?.focus();
        }
      }}
    >
      {rows.map(({ key, driver, label, spokenLabel, initials, left, fill, tone }) => {
        const open = key === openKey;
        const away = expanded && !open;
        return (
          <button
            key={key}
            ref={open ? openButton : undefined}
            type="button"
            inert={away}
            aria-expanded={open}
            aria-label={`${spokenLabel}: ${left === null ? unavailable : percentText(left)}`}
            onClick={() => {
              setOpenKey(open ? null : key);
              setDetailKey(key);
            }}
            style={{ flexGrow: away ? 0 : open ? openShare : 1 }}
            className={cn(
              "grid basis-0 cursor-pointer content-center justify-items-center gap-0.5 overflow-hidden rounded-lg transition-[flex-grow,min-width,opacity] hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              motion,
              away ? "min-w-0 opacity-0" : "min-w-8",
            )}
          >
            <svg
              aria-hidden="true"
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
            <span
              aria-hidden="true"
              className="flex items-center gap-0.5 text-3xs font-medium leading-none text-muted-foreground"
            >
              <ProviderInstanceIcon
                driverKind={driver}
                displayName={label}
                iconClassName="size-2.5"
              />
              {initials}
            </span>
          </button>
        );
      })}
      <div
        inert={!expanded}
        style={{ flexGrow: expanded ? rows.length - openShare : 0 }}
        className={cn(
          "grid min-w-0 basis-0 items-center overflow-hidden transition-[flex-grow,opacity,translate]",
          motion,
          !expanded && "translate-x-2 opacity-0",
        )}
      >
        {detail ? (
          <Link
            to="/usage"
            onClick={() => {
              openUsageLimits();
              onOpenUsage();
            }}
            className="grid min-w-0 gap-0.5 rounded-lg px-2 text-2xs leading-tight text-muted-foreground hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <span className="truncate text-xs font-medium text-foreground">
              {detail.spokenLabel}
            </span>
            {detail.windows.length === 0 ? <span>{gt`No limits reported.`}</span> : null}
            {detail.windows.map((window) => (
              <span key={window.id} className="flex min-w-0 justify-between gap-2 tabular-nums">
                <span className="truncate">
                  {gt`${{ label: usageWindowLabel(window, m) }}: ${{ value: percentText(remainingPercent(window)) }}`}
                </span>
                <span className="shrink-0 @2xs:hidden">
                  {formatResetsIn(window, now, m, "refill")}
                </span>
                <span className="hidden shrink-0 @2xs:inline">
                  {formatResetsIn(window, now, m)}
                </span>
              </span>
            ))}
          </Link>
        ) : null}
      </div>
    </section>
  );
}
