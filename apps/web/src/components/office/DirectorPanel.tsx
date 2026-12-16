import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { OfficeDepartment } from "@t3tools/contracts";
import type { OfficeIdentity } from "@t3tools/shared/officeIdentity";
import { Link } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { ChevronDownIcon } from "lucide-react";
import * as Schema from "effect/Schema";
import { type ReactNode, useState } from "react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { cn } from "../../lib/utils";
import { useQuietThreadShells } from "../../state/entities";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import { RelativeTime } from "../RelativeTime";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { OfficeAvatar, OfficeFigure } from "../sidebar/OfficeAvatar";
import { PokedexLensGlass, PokedexLights } from "../sidebar/PokedexCasing";
import { resolveSidebarThreadStatus } from "../sidebar/SidebarThreadRow";
import {
  directorPanelData,
  type DirectorPanelMember,
  type DirectorPanelRow,
} from "./directorPanel.logic";
import { officeHeadcount, officeThreadRef } from "./officePage.logic";

const OPEN_STORAGE_KEY = "t3code:director-panel-open:v1";
const ROWS_AT_FIRST = 4;

const screenClassName =
  "min-w-0 rounded-md border-2 border-pokedex-shade bg-office-glass text-office-phosphor";
const rowClassName = "flex w-full min-w-0 gap-2.5 rounded-sm px-2 py-2 text-left outline-hidden";
const pressableClassName =
  "cursor-pointer hover:bg-office-phosphor/12 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-office-phosphor";

const memberName = (identity: OfficeIdentity) =>
  identity.kind === "agent" && identity.number !== null
    ? `${identity.name} ${identity.number}`
    : identity.name;

/** One member's line. It opens their thread, unless that is the one on screen. */
function MemberRow(props: {
  readonly row: DirectorPanelRow;
  readonly here: boolean;
  readonly children: ReactNode;
}) {
  const { identity, thread, at } = props.row;
  const about =
    identity.kind === "agent"
      ? [identity.task, identity.customer].filter(Boolean).join(" · ")
      : identity.kind === "director"
        ? identity.department
        : identity.role;
  const content = (
    <>
      <OfficeAvatar identity={identity} size={28} className="bg-white/12" />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2 font-mono text-xs">
          <span className="shrink-0 font-semibold">{memberName(identity)}</span>
          <span className="min-w-0 flex-1 truncate opacity-75">{about}</span>
          {at === null ? null : (
            <span className="shrink-0 tabular-nums opacity-75">
              <RelativeTime timestamp={at} />
            </span>
          )}
        </span>
        {props.children}
      </span>
    </>
  );
  return props.here ? (
    <div className={rowClassName}>{content}</div>
  ) : (
    <Link
      to="/$environmentId/$threadId"
      params={buildThreadRouteParams(officeThreadRef(thread).scoped)}
      className={cn(rowClassName, pressableClassName)}
    >
      {content}
    </Link>
  );
}

function Screen<Row extends DirectorPanelRow>(props: {
  readonly title: string;
  readonly tone: string;
  readonly rows: ReadonlyArray<Row>;
  readonly empty: string;
  readonly hereId: string;
  readonly className?: string;
  readonly children: (row: Row) => ReactNode;
}) {
  const gt = useGT();
  const [all, setAll] = useState(false);
  const rows = all ? props.rows : props.rows.slice(0, ROWS_AT_FIRST);
  const hidden = props.rows.length - rows.length;
  return (
    <section aria-label={props.title} className={cn(screenClassName, "p-1", props.className)}>
      <h3 className="flex items-baseline gap-2 px-2 pt-1.5 pb-1 font-mono font-semibold text-xs">
        <span aria-hidden className={cn("size-2 self-center rounded-full", props.tone)} />
        <span className="flex-1">{props.title}</span>
        <span className="tabular-nums">{props.rows.length}</span>
      </h3>
      {rows.length === 0 ? (
        <p className="px-2 pt-1 pb-2 text-sm opacity-75">{props.empty}</p>
      ) : (
        <ul>
          {rows.map((row) => (
            <li key={row.thread.id}>
              <MemberRow row={row} here={row.thread.id === props.hereId}>
                {props.children(row)}
              </MemberRow>
            </li>
          ))}
        </ul>
      )}
      {hidden > 0 ? (
        <button
          type="button"
          className={cn(
            "min-h-8 w-full rounded-sm px-2 text-center font-mono text-xs outline-hidden any-pointer-coarse:min-h-11",
            pressableClassName,
          )}
          onClick={() => setAll(true)}
        >
          {gt`Show ${{ count: hidden }} more`}
        </button>
      ) : null}
    </section>
  );
}

const reportClassName = "mt-0.5 line-clamp-3 text-pretty text-sm text-white/90";

function AskBody({ row }: { row: DirectorPanelRow & { readonly asks: ReadonlyArray<string> } }) {
  const gt = useGT();
  const { thread, asks, text } = row;
  const lastVisitedAt = useUiStateStore(
    (state) => state.threadLastVisitedAtById[officeThreadRef(thread).key],
  );
  const { topStatus } = resolveSidebarThreadStatus(
    thread,
    resolveThreadLastVisitedAt(thread.lastVisitedAt, lastVisitedAt),
    null,
    gt,
  );
  return (
    <>
      {asks.length > 0 ? (
        <ul className="mt-1 space-y-1 text-sm text-white/90">
          {asks.map((ask) => (
            <li key={ask} className="flex gap-2">
              <span aria-hidden className="mt-1.5 size-1.5 shrink-0 bg-office-brass" />
              <span className="min-w-0 text-pretty" dir="auto">
                {ask}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <span className="mt-0.5 block font-medium text-office-brass text-sm">
            {topStatus?.label ?? gt`Stopped before finishing`}
          </span>
          {text === null ? null : (
            <span className={reportClassName} dir="auto">
              {text}
            </span>
          )}
        </>
      )}
    </>
  );
}

/** The team as its party of Pokémon: who is on it, and how each one is doing. */
function Party(props: {
  readonly members: ReadonlyArray<DirectorPanelMember>;
  readonly toneOf: (thread: EnvironmentThreadShell) => { tone: string; label: string };
}) {
  const gt = useGT();
  return (
    <ul aria-label={gt`Team`} className="flex flex-wrap gap-1">
      {props.members.map(({ thread, identity }) => {
        const { tone, label } = props.toneOf(thread);
        const name = memberName(identity);
        return (
          <li key={thread.id}>
            <Link
              to="/$environmentId/$threadId"
              params={buildThreadRouteParams(officeThreadRef(thread).scoped)}
              aria-label={`${name}: ${label}`}
              className={cn(
                "relative flex min-h-11 items-center gap-1.5 rounded-sm px-1.5 font-mono text-xs outline-hidden",
                pressableClassName,
              )}
            >
              <span className="relative">
                <OfficeAvatar identity={identity} size={28} className="bg-white/12" />
                <span
                  aria-hidden
                  className={cn(
                    "absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-office-glass",
                    tone,
                  )}
                />
              </span>
              {name}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * What a director answers for, on an open Pokédex above their chat: what waits on the user, what
 * the team does now and what it last finished. `fills` takes the place of an empty conversation.
 */
export function DirectorPanel(props: {
  readonly thread: EnvironmentThreadShell;
  readonly identity: Exclude<OfficeIdentity, { kind: "agent" }>;
  readonly departments: ReadonlyArray<OfficeDepartment>;
  readonly fills: boolean;
  readonly bottomInset: number;
}) {
  const { thread, identity, fills } = props;
  const gt = useGT();
  const threads = useQuietThreadShells();
  const [kept, setKept] = useLocalStorage(OPEN_STORAGE_KEY, true, Schema.Boolean);
  const open = fills || kept;
  const { members, asks, doing, done } = directorPanelData(thread, threads, props.departments);
  const team = members.slice(1);
  const { working } = officeHeadcount(members.map((member) => member.thread));
  const asking = new Set(asks.map((row) => row.thread.id));
  const busy = new Set(doing.map((row) => row.thread.id));
  const readouts = [
    { key: "team", value: team.length, label: gt`Team`, className: "" },
    {
      key: "asks",
      value: asks.length,
      label: gt({ context: "how many agents wait for the user" })`Waiting for you`,
      className: asks.length > 0 ? "text-office-brass" : "",
    },
    {
      key: "doing",
      value: doing.length,
      label: gt({ context: "how many agents are busy" })`Working`,
      className: "",
    },
    {
      key: "done",
      value: done.length,
      label: gt({ context: "how many agents finished their work" })`Finished`,
      className: "",
    },
  ];
  const place = identity.kind === "director" ? identity.department : identity.role;
  const lid = (
    <>
      <PokedexLensGlass />
      <PokedexLights needsYou={asks.length > 0} working={working > 0} />
      <span className="min-w-0 flex-1 truncate font-semibold text-sm text-white">
        {open ? null : identity.name}
      </span>
      {open ? null : (
        <span className="truncate text-white text-xs tabular-nums">
          {asks.length > 0
            ? gt`${{ count: asks.length }} waiting for you`
            : gt`${{ count: doing.length }} working`}
        </span>
      )}
    </>
  );
  return (
    <div
      className={cn(
        "chat-composer-lane scrollbar-gutter-both w-full",
        fills
          ? "absolute inset-0 z-10 overflow-y-auto pt-4"
          : "flex max-h-[55%] min-h-0 shrink-0 flex-col pt-3 max-sm:max-h-[45%]",
      )}
      style={fills ? { paddingBottom: props.bottomInset + 16 } : undefined}
    >
      <section
        aria-label={gt`${{ name: identity.name }}'s panel`}
        className="@container mx-auto flex min-h-0 w-full max-w-(--chat-content-max-width) flex-col rounded-xl border-pokedex-shade border-b-4 bg-pokedex-shell p-2.5"
      >
        {fills ? (
          <div className="flex min-h-9 items-center gap-2.5 pb-2">{lid}</div>
        ) : (
          <button
            type="button"
            aria-expanded={open}
            aria-label={
              open
                ? gt`Fold ${{ name: identity.name }}'s panel`
                : gt`Unfold ${{ name: identity.name }}'s panel`
            }
            className={cn(
              "flex min-h-9 w-full shrink-0 cursor-pointer items-center gap-2.5 rounded-md text-left outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white any-pointer-coarse:min-h-11",
              open && "pb-2",
            )}
            onClick={() => setKept(!open)}
          >
            {lid}
            <ChevronDownIcon
              aria-hidden
              className={cn("size-4 shrink-0 text-white", open && "rotate-180")}
            />
          </button>
        )}
        {open ? (
          <div
            className={cn(
              "grid min-h-0 gap-2 @2xl:grid-cols-2",
              !fills && "overflow-y-auto overscroll-contain rounded-md",
            )}
          >
            <header
              className={cn(
                screenClassName,
                "flex flex-wrap items-center gap-x-4 gap-y-2 p-3 @2xl:col-span-2",
              )}
            >
              <span className={cn("rounded-md bg-white/10", !fills && "@max-2xl:hidden")}>
                <OfficeFigure identity={identity} />
              </span>
              <div className="min-w-32 flex-1">
                {identity.kind === "director" ? (
                  <p className="font-mono text-xs opacity-75">
                    {gt({ context: "Pokédex number of a species" })`No. ${{
                      number: String(identity.species + 1).padStart(3, "0"),
                    }}`}
                  </p>
                ) : null}
                <h2 className="truncate font-semibold text-white text-xl">{identity.name}</h2>
                <p className="truncate text-sm">{place}</p>
              </div>
              <dl className="grid grid-cols-4 gap-x-4 text-center max-sm:w-full">
                {readouts.map(({ key, value, label, className }) => (
                  <div key={key} className={cn("flex flex-col-reverse justify-end", className)}>
                    <dt className="text-xs">{label}</dt>
                    <dd className="font-mono font-semibold text-2xl tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
              {team.length === 0 ? (
                <p className="w-full text-sm opacity-75">
                  <T>
                    Nobody on the team yet. Ask below for something, and whoever starts shows up
                    here.
                  </T>
                </p>
              ) : (
                <div
                  className={cn(
                    "w-full border-office-phosphor/25 border-t pt-2",
                    !fills && "@max-2xl:hidden",
                  )}
                >
                  <Party
                    members={team}
                    toneOf={({ id }) =>
                      asking.has(id)
                        ? { tone: "bg-pokedex-red", label: gt`waiting for you` }
                        : busy.has(id)
                          ? { tone: "bg-pokedex-yellow", label: gt`working` }
                          : { tone: "bg-pokedex-green", label: gt`free` }
                    }
                  />
                </div>
              )}
            </header>
            <Screen
              title={gt`Waiting for your decision`}
              tone="bg-pokedex-red"
              rows={asks}
              hereId={thread.id}
              empty={gt`Nothing waits for you.`}
              className="@2xl:col-span-2"
            >
              {(row) => <AskBody row={row} />}
            </Screen>
            <Screen
              title={gt`Doing now`}
              tone="bg-pokedex-yellow"
              rows={doing}
              hereId={thread.id}
              empty={gt`Nobody is working right now.`}
            >
              {({ text }) =>
                text === null ? null : (
                  <span className={reportClassName} dir="auto">
                    {text}
                  </span>
                )
              }
            </Screen>
            <Screen
              title={gt`Done lately`}
              tone="bg-pokedex-green"
              rows={done}
              hereId={thread.id}
              empty={gt`Nothing finished yet.`}
            >
              {({ text }) => (
                <span className={reportClassName} dir="auto">
                  {text}
                </span>
              )}
            </Screen>
          </div>
        ) : null}
      </section>
    </div>
  );
}
