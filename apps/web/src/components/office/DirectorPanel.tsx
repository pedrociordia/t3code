import { useDeadlinePassed } from "../../hooks/useDeadline";
import { officeReviewAt } from "@t3tools/shared/officeFollowUps";
import { openOfficeSeatDialog } from "./OfficeSeatDialog";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { OfficeDepartment } from "@t3tools/contracts";
import type { OfficeIdentity } from "@t3tools/shared/officeIdentity";
import { T, useGT } from "gt-react";
import { ChevronDownIcon, InfoIcon } from "lucide-react";
import * as Schema from "effect/Schema";
import {
  createContext,
  type CSSProperties,
  type ReactNode,
  use,
  useId,
  useRef,
  useState,
} from "react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { cn } from "../../lib/utils";
import { useQuietThreadShells } from "../../state/entities";
import { useUiStateStore } from "../../uiStateStore";
import { RelativeTime } from "../RelativeTime";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { OfficeAvatar, OfficeFigure } from "../sidebar/OfficeAvatar";
import { PokedexLensGlass, PokedexLights } from "../sidebar/PokedexCasing";
import { resolveSidebarThreadStatus } from "../sidebar/SidebarThreadRow";
import { Popover, PopoverCreateHandle, PopoverPopup, PopoverTrigger } from "../ui/popover";
import {
  directorPanelData,
  type DirectorPanelDepartment,
  type DirectorPanelMember,
  type DirectorPanelRow,
} from "./directorPanel.logic";
import { MemberDetails, type MemberDetailsSubject } from "./MemberDetails";
import { memberName, memberWork } from "./officeMember";
import { officeAtRest, officeThreadRef } from "./officePage.logic";

const OPEN_STORAGE_KEY = "t3code:director-panel-open:v1";
const ROWS_AT_FIRST = 4;
const DEPARTMENT_DOING_MAX = 2;

const screenClassName =
  "min-w-0 rounded-md border-2 border-pokedex-shade bg-office-glass text-office-phosphor";
const rowClassName = "flex w-full min-w-0 gap-2.5 rounded-sm px-2 py-2 text-left outline-hidden";
const pressableClassName =
  "cursor-pointer hover:bg-office-phosphor/12 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-office-phosphor";

const restingAvatarClassName = "opacity-55 grayscale";
const DETAILS_DELAY_MS = 350;

interface PanelActions {
  readonly details: ReturnType<typeof PopoverCreateHandle<MemberDetailsSubject>>;
  readonly onCite: (subject: MemberDetailsSubject) => void;
}
const PanelActionsContext = createContext<PanelActions | null>(null);

/**
 * Something on the panel the user can answer: pressing it quotes it in the chat below, and
 * resting on it explains it. Touch and the keyboard get a button of their own for the second.
 */
function Citable(props: {
  readonly subject: MemberDetailsSubject;
  readonly label?: string;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const actions = use(PanelActionsContext);
  if (actions === null) return null;
  const { subject } = props;
  return (
    <div className="relative flex min-w-0 items-stretch">
      <PopoverTrigger
        handle={actions.details}
        payload={subject}
        openOnHover
        delay={DETAILS_DELAY_MS}
        data-cites=""
        aria-label={props.label}
        aria-haspopup={undefined}
        aria-expanded={undefined}
        aria-controls={undefined}
        render={
          <button type="button" className={cn(rowClassName, pressableClassName, props.className)} />
        }
        onClick={() => {
          actions.details.close();
          actions.onCite(subject);
        }}
      >
        {props.children}
      </PopoverTrigger>
      <PopoverTrigger
        handle={actions.details}
        payload={subject}
        aria-label={gt`About ${{ name: memberName(subject.member.identity) }}`}
        render={
          <button
            type="button"
            className={cn(
              "flex min-h-11 w-11 shrink-0 items-center justify-center rounded-sm outline-hidden",
              pressableClassName,
            )}
          />
        }
      >
        <InfoIcon aria-hidden className="size-4" />
      </PopoverTrigger>
    </div>
  );
}

function MemberLine({ row }: { readonly row: DirectorPanelRow }) {
  const { identity, at } = row;
  return (
    <span className="flex items-baseline gap-2 font-mono text-xs">
      <span className="shrink-0 font-semibold">{memberName(identity)}</span>
      <span className="min-w-0 flex-1 truncate opacity-75">{memberWork(identity)}</span>
      {at === null ? null : (
        <span className="shrink-0 tabular-nums opacity-75">
          <RelativeTime timestamp={at} />
        </span>
      )}
    </span>
  );
}

/** One member's line, with what they do or last said. */
function MemberRow(props: { readonly row: DirectorPanelRow; readonly side?: "left" | "right" }) {
  const { row, side = "right" } = props;
  const { text } = row;
  return (
    <Citable subject={{ member: row, quote: text, side }}>
      <OfficeAvatar identity={row.identity} size={28} className="bg-white/12" />
      <span className="min-w-0 flex-1">
        <MemberLine row={row} />
        {text === null ? null : (
          <span className={reportClassName} dir="auto">
            {text}
          </span>
        )}
      </span>
    </Citable>
  );
}

function Screen<Row extends DirectorPanelRow>(props: {
  readonly title: string;
  readonly tone: string;
  readonly rows: ReadonlyArray<Row>;
  readonly empty: string;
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
            <li key={row.thread.id}>{props.children(row)}</li>
          ))}
        </ul>
      )}
      {hidden > 0 ? (
        <button
          type="button"
          className={cn(
            "min-h-8 w-full rounded-sm px-2 text-center font-mono text-xs outline-hidden",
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

/** Who waits on the user, then each thing they ask, which is answered on its own. */
/** Update the existing failure row in place. Navigation and restarts never enqueue a turn. */
function FailureStatus({ thread, label }: { thread: EnvironmentThreadShell; label: string }) {
  const gt = useGT();
  const due =
    thread.source && thread.latestRun?.status === "failed"
      ? officeReviewAt(thread.source, performance.timeOrigin)
      : null;
  return useDeadlinePassed(due) ? gt`No progress for 30 minutes. Review the failed turn.` : label;
}

function AskRow({ row }: { row: DirectorPanelRow & { readonly asks: ReadonlyArray<string> } }) {
  const gt = useGT();
  const { thread, identity, asks, text } = row;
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
      <Citable subject={{ member: row, quote: asks.length > 0 ? null : text }}>
        <OfficeAvatar identity={identity} size={28} className="bg-white/12" />
        <span className={cn("min-w-0 flex-1", asks.length > 0 && "self-center")}>
          <MemberLine row={row} />
          {asks.length > 0 ? null : (
            <>
              <span className="mt-0.5 block font-medium text-office-brass text-sm">
                {typeof topStatus?.label === "string" ? (
                  <FailureStatus thread={thread} label={topStatus.label} />
                ) : (
                  (topStatus?.label ?? gt`Stopped before finishing`)
                )}
              </span>
              {text === null ? null : (
                <span className={reportClassName} dir="auto">
                  {text}
                </span>
              )}
            </>
          )}
        </span>
      </Citable>
      {asks.length === 0 ? null : (
        <ul className="pb-1 pl-8">
          {asks.map((ask) => (
            <li key={ask}>
              <Citable
                subject={{ member: row, quote: ask }}
                className="gap-2 py-1 text-sm text-white/90"
              >
                <span aria-hidden className="mt-1.5 size-1.5 shrink-0 bg-office-brass" />
                <span className="min-w-0 text-pretty" dir="auto">
                  {ask}
                </span>
              </Citable>
            </li>
          ))}
        </ul>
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
      {props.members.map((member) => {
        const { thread, identity } = member;
        const { tone, label } = props.toneOf(thread);
        const name = memberName(identity);
        return (
          <li key={thread.id}>
            <Citable
              subject={{ member, quote: null }}
              label={`${name}: ${label}`}
              className={cn(
                "min-h-11 items-center gap-1.5 px-1.5 py-0 font-mono text-xs",
                officeAtRest(thread) && "text-white/60 hover:text-office-phosphor",
              )}
            >
              <span className="relative">
                <OfficeAvatar
                  identity={identity}
                  size={28}
                  className={cn("bg-white/12", officeAtRest(thread) && restingAvatarClassName)}
                />
                <span
                  aria-hidden
                  className={cn(
                    "absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-office-glass",
                    tone,
                  )}
                />
              </span>
              {name}
            </Citable>
          </li>
        );
      })}
    </ul>
  );
}

/** One line of a department's card: who, and what they do or last said. */
function DepartmentLine(props: { readonly row: DirectorPanelRow; readonly busy: boolean }) {
  const gt = useGT();
  const { identity, text, at } = props.row;
  return (
    <Citable
      subject={{ member: props.row, quote: text }}
      className="min-h-7 items-center gap-2 py-1 text-xs"
    >
      <span
        aria-hidden
        className={cn(
          "size-2 shrink-0 rounded-full",
          props.busy ? "bg-pokedex-yellow" : "bg-pokedex-green",
        )}
      />
      <span className="sr-only">{props.busy ? gt`Doing now` : gt`Done lately`}</span>
      <span className="shrink-0 font-mono font-semibold">{memberName(identity)}</span>
      <span className="min-w-0 flex-1 truncate text-white/90" dir="auto">
        {text ?? memberWork(identity)}
      </span>
      {at === null ? null : (
        <span className="shrink-0 font-mono tabular-nums opacity-75">
          <RelativeTime timestamp={at} />
        </span>
      )}
    </Citable>
  );
}

/** How one department is doing, for whoever answers for all of them. */
function DepartmentCard(props: DirectorPanelDepartment) {
  const gt = useGT();
  const { department, director, people, asking, doing, done } = props;
  const busy = doing.slice(0, DEPARTMENT_DOING_MAX);
  const resting = doing.length === 0;
  const counts = [
    { key: "people", value: gt`${{ count: people }} on the team`, className: "opacity-75" },
    ...(doing.length > 0
      ? [{ key: "doing", value: gt`${{ count: doing.length }} working`, className: "" }]
      : []),
    ...(asking > 0
      ? [
          {
            key: "asking",
            value: gt`${{ count: asking }} waiting for you`,
            className: "font-semibold text-office-brass",
          },
        ]
      : []),
  ];
  const heading = (
    <>
      {director === null ? (
        <span aria-hidden className="flex size-9 shrink-0 items-center justify-center text-xl">
          {department.emoji}
        </span>
      ) : (
        <OfficeAvatar
          identity={director.identity}
          size={36}
          className={cn("bg-white/12", resting && restingAvatarClassName)}
        />
      )}
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block truncate font-semibold text-sm",
            resting ? "text-white/60" : "text-white",
          )}
        >
          {department.name}
        </span>
        <span className="flex flex-wrap gap-x-2.5 text-xs tabular-nums">
          {counts.map(({ key, value, className }) => (
            <span key={key} className={className}>
              {value}
            </span>
          ))}
        </span>
      </span>
    </>
  );
  const headingClassName = "min-h-11 items-center py-1";
  return (
    <li className={cn(screenClassName, "p-1 @2xl:last:odd:col-span-2")}>
      {director === null ? (
        <div className={cn(rowClassName, headingClassName)}>{heading}</div>
      ) : (
        <Citable subject={{ member: director, quote: null }} className={headingClassName}>
          {heading}
        </Citable>
      )}
      {busy.map((row) => (
        <DepartmentLine key={row.thread.id} row={row} busy />
      ))}
      {done.slice(0, 1).map((row) => (
        <DepartmentLine key={row.thread.id} row={row} busy={false} />
      ))}
    </li>
  );
}

/**
 * What a director answers for, on an open Pokédex above their chat: what waits on the user, what
 * the team does now and what it last finished. The trainer gets that department by department.
 * `fills` takes the place of an empty conversation.
 */
export function DirectorPanel(props: {
  readonly thread: EnvironmentThreadShell;
  readonly identity: Exclude<OfficeIdentity, { kind: "agent" }>;
  readonly departments: ReadonlyArray<OfficeDepartment>;
  readonly fills: boolean;
  readonly bottomInset: number;
  /** Puts what the user pressed in the chat's composer, ready for their answer. */
  readonly onCite: (subject: MemberDetailsSubject) => void;
}) {
  const { thread, identity, fills, onCite } = props;
  const gt = useGT();
  const [details] = useState(() => PopoverCreateHandle<MemberDetailsSubject>());
  const threads = useQuietThreadShells();
  const [initial] = useLocalStorage(OPEN_STORAGE_KEY, true, Schema.Boolean);
  const [open, setOpen] = useLocalStorage(
    JSON.stringify([OPEN_STORAGE_KEY, thread.environmentId, thread.id]),
    initial,
    Schema.Boolean,
  );
  const control = useRef<HTMLButtonElement>(null);
  const bodyId = useId();
  const { members, asks, doing, done, departments } = directorPanelData(
    thread,
    threads,
    props.departments,
  );
  const team = members.slice(1);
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
      <PokedexLights needsYou={asks.length > 0} working={doing.length > 0} />
      <span className="min-w-0 flex-1 truncate font-semibold text-sm text-white">
        {identity.name}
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
    <PanelActionsContext value={{ details, onCite }}>
      <div
        className={cn(
          "chat-composer-lane scrollbar-gutter-both w-full",
          fills
            ? "absolute inset-0 z-10 flex min-h-0 flex-col pt-4"
            : "flex max-h-[48%] min-h-0 shrink-0 flex-col pt-3 max-sm:max-h-[40%]",
        )}
        style={fills ? { paddingBottom: props.bottomInset + 16 } : undefined}
      >
        <section
          aria-label={gt`${{ name: identity.name }}'s panel`}
          className="@container mx-auto flex min-h-0 w-full max-w-(--chat-content-max-width) flex-col rounded-xl border-pokedex-shade border-b-4 bg-pokedex-shell p-2.5"
        >
          <button
            type="button"
            ref={control}
            aria-expanded={open}
            aria-controls={open ? bodyId : undefined}
            aria-label={
              open
                ? gt`Fold ${{ name: identity.name }}'s panel`
                : gt`Unfold ${{ name: identity.name }}'s panel`
            }
            className={cn(
              "flex min-h-11 w-full shrink-0 cursor-pointer items-center gap-2.5 rounded-md text-left outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white",
              open && "pb-2",
            )}
            onClick={() => setOpen(!open)}
          >
            {lid}
            <span className="shrink-0 text-sm font-medium text-white">
              {open ? gt`Fold` : gt`Unfold`}
            </span>
            <ChevronDownIcon
              aria-hidden
              className={cn("size-4 shrink-0 text-white", open && "rotate-180")}
            />
          </button>
          {open ? (
            <div
              id={bodyId}
              role="region"
              aria-label={identity.name}
              tabIndex={0}
              onKeyDown={(event) => {
                if (
                  event.defaultPrevented ||
                  event.key !== "Escape" ||
                  !event.currentTarget.contains(event.target as Node)
                )
                  return;
                event.stopPropagation();
                setOpen(false);
                control.current?.focus({ preventScroll: true });
              }}
              className="grid min-h-0 gap-2 overflow-y-auto overscroll-contain rounded-md focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white @2xl:grid-cols-2"
            >
              <header
                className={cn(
                  screenClassName,
                  "flex flex-wrap items-center gap-x-4 gap-y-2 p-3 @2xl:col-span-2",
                )}
              >
                <span
                  className={cn(
                    "rounded-md bg-white/10",
                    !fills && (departments.length > 0 ? "hidden" : "@max-2xl:hidden"),
                  )}
                >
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
                ) : departments.length > 0 ? null : (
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
              {departments.length > 0 ? (
                <ul aria-label={gt`Departments`} className="contents">
                  {departments.map((entry) => (
                    <DepartmentCard key={entry.department.id} {...entry} />
                  ))}
                </ul>
              ) : null}
              <Screen
                title={gt`Waiting for your decision`}
                tone="bg-pokedex-red"
                rows={asks}
                empty={gt`Nothing waits for you.`}
                className="@2xl:col-span-2"
              >
                {(row) => <AskRow row={row} />}
              </Screen>
              {departments.length > 0 ? null : (
                <>
                  <Screen
                    title={gt`Doing now`}
                    tone="bg-pokedex-yellow"
                    rows={doing}
                    empty={gt`Nobody is working right now.`}
                  >
                    {(row) => <MemberRow row={row} />}
                  </Screen>
                  <Screen
                    title={gt`Done lately`}
                    tone="bg-pokedex-green"
                    rows={done}
                    empty={gt`Nothing finished yet.`}
                  >
                    {(row) => <MemberRow row={row} side="left" />}
                  </Screen>
                </>
              )}
            </div>
          ) : null}
        </section>
      </div>
      <Popover
        handle={details}
        onOpenChange={(_, event) => {
          // Pressing the line itself quotes it; only its own button explains it on a press.
          if (event.reason === "trigger-press" && event.trigger?.hasAttribute("data-cites"))
            event.cancel();
        }}
      >
        {({ payload }) => (
          <PopoverPopup
            side={payload?.side ?? "right"}
            align="start"
            style={{ "--glass-opacity": "94%" } as CSSProperties}
            width="detail"
            aria-label={payload && memberName(payload.member.identity)}
            padding="none"
            touchBackdrop
            collisionAvoidance={{ side: "shift", align: "shift" }}
          >
            {payload === undefined ? null : (
              <MemberDetails
                key={payload.member.thread.id}
                subject={payload}
                here={payload.member.thread.id === thread.id}
                onConfigure={() => {
                  details.close();
                  openOfficeSeatDialog({ kind: "thread", thread: payload.member.thread });
                }}
                onReply={() => {
                  details.close();
                  onCite(payload);
                }}
              />
            )}
          </PopoverPopup>
        )}
      </Popover>
    </PanelActionsContext>
  );
}
