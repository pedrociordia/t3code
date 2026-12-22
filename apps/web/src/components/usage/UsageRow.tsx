import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import type { ReactNode } from "react";

import { cn } from "../../lib/utils";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { readUsagePagePreferences, saveUsagePagePreferences } from "./usagePagePreferences";

export type UsageTone = "error" | "warning" | null;

export function limitTone(left: number, ahead: boolean): UsageTone {
  if (left <= 10) return "error";
  if (left <= 20 || ahead) return "warning";
  return null;
}

export function openUsageLimits() {
  saveUsagePagePreferences({ ...readUsagePagePreferences(), metric: "limits" });
}

/** One label, hairline, and value row; the whole row opens the details tooltip. With `opensUsage` it links to the usage page. */
export function UsageRow({
  label,
  fill,
  tone,
  tick = null,
  value,
  countdown,
  ariaValue = value,
  description = [],
  tooltip,
  tooltipSide = "left",
  wrap = false,
  accent = false,
  muted = false,
  opensUsage = false,
  onOpenUsage,
}: {
  readonly label: string;
  /** Bar fill from 0 to 100. Null hides the bar. */
  readonly fill: number | null;
  readonly tone: UsageTone;
  /** A marker on the bar, from 0 to 100. */
  readonly tick?: number | null;
  readonly value: string;
  readonly countdown?: string | null;
  readonly ariaValue?: string;
  /** Tooltip details a screen reader reads after the value, as part of the row's name. */
  readonly description?: readonly string[];
  readonly tooltip: ReactNode;
  readonly tooltipSide?: "left" | "right";
  readonly wrap?: boolean;
  /** Colors a bar that has no tone yet, for rows that stand alone. */
  readonly accent?: boolean;
  readonly muted?: boolean;
  readonly opensUsage?: boolean;
  readonly onOpenUsage?: () => void;
}) {
  const gt = useGT();
  // A description is only read on focus, so NVDA browse mode would skip these details.
  const rowProps = {
    "aria-label": [gt`${{ label }}: ${{ value: ariaValue }}`, ...description].join(". "),
    className: cn(
      "col-span-3 grid grid-cols-subgrid items-center rounded-lg px-2.5 outline-none hover:bg-black/[0.035] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-popup-open:bg-black/[0.035] dark:hover:bg-white/[0.08] dark:data-popup-open:bg-white/[0.08]",
      wrap ? "min-h-6 py-1 any-pointer-coarse:min-h-11" : "h-6",
      opensUsage
        ? "group cursor-pointer active:bg-black/[0.06] dark:active:bg-white/[0.12]"
        : "cursor-default",
    ),
  };
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          opensUsage ? (
            <Link
              to="/usage"
              onClick={() => {
                openUsageLimits();
                onOpenUsage?.();
              }}
              {...rowProps}
            />
          ) : (
            <div tabIndex={0} {...rowProps} />
          )
        }
      >
        <span
          className={cn(
            "text-muted-foreground group-hover:text-foreground",
            wrap ? "wrap-anywhere" : "max-w-28 truncate",
          )}
        >
          {label}
        </span>
        {fill !== null ? (
          <span className="relative h-[3px] rounded-full bg-muted-foreground/30 dark:bg-muted-foreground/20 forced-colors:outline">
            {fill > 0 ? (
              <span
                className={cn(
                  "absolute inset-y-0 left-0 rounded-full",
                  "forced-colors:bg-[Highlight]",
                  tone === "error"
                    ? "bg-error"
                    : tone === "warning"
                      ? "bg-warning"
                      : accent
                        ? "bg-info"
                        : muted
                          ? "bg-muted-foreground"
                          : "bg-foreground/80",
                )}
                style={{ width: `max(${fill}%, 6px)` }}
              />
            ) : null}
            {tick !== null ? (
              <span
                aria-hidden
                className="absolute -top-[3px] h-[9px] w-px -translate-x-1/2 bg-foreground/75"
                style={{ left: `clamp(0.5px, ${tick}%, calc(100% - 0.5px))` }}
              />
            ) : null}
          </span>
        ) : null}
        <span
          className={cn(
            // Text-only rows span the bar column so they never widen the shared value column.
            "text-end font-medium tabular-nums",
            countdown
              ? "max-w-24 wrap-anywhere"
              : wrap && fill === null
                ? "wrap-anywhere"
                : "whitespace-nowrap",
            fill === null && "col-span-2",
            tone === "error"
              ? "text-error-foreground"
              : tone === "warning"
                ? "text-warning-foreground"
                : fill === null
                  ? "text-muted-foreground"
                  : "text-foreground/80",
          )}
        >
          {value}
          {countdown ? (
            <span className="ms-1.5 inline-block font-normal text-muted-foreground">
              {countdown}
            </span>
          ) : null}
        </span>
      </TooltipTrigger>
      {/* Rows sit 8px inside the card; clear its edge instead of overlapping it. */}
      <TooltipPopup side={tooltipSide} sideOffset={16}>
        <div className="flex flex-col gap-0.5">
          {tooltip}
          {opensUsage ? <span className="text-muted-foreground">{gt`Open usage`}</span> : null}
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}
