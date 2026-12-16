import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { OfficeIdentity } from "@t3tools/shared/officeIdentity";
import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { PlusIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "../../lib/utils";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { OfficeFigure } from "../sidebar/OfficeAvatar";
import { resolveSidebarThreadStatus, ThreadTopStatusLabel } from "../sidebar/SidebarThreadRow";
import { OfficeScreenGlyph, type OfficeScreen } from "./OfficeScreenGlyph";
import { officeAtRest, officeScreenOf, officeStanding, officeThreadRef } from "./officePage.logic";

export type OfficeDeskRank = "boss" | "agent";

/** The wall, whoever sits there, then the desk in front of them with their monitor. */
function DeskScene(props: {
  readonly rank: OfficeDeskRank;
  readonly screen: OfficeScreen;
  readonly children?: ReactNode;
}) {
  const boss = props.rank === "boss";
  const width = boss ? 160 : 136;
  return (
    <span aria-hidden className="relative block h-24 shrink-0" style={{ width }}>
      <span className={cn("absolute top-1", boss ? "left-9" : "left-2")}>{props.children}</span>
      <svg
        viewBox={`0 0 ${width} 96`}
        className="absolute inset-0 size-full"
        shapeRendering="crispEdges"
      >
        {boss ? (
          // A plant and a nameplate tell the corner office apart from the other desks.
          <g>
            <path
              className="fill-office-leaf"
              d="M14 40h4v-8h4v8h4v-4h4v8h-4v4h-4v8h-8v-8h-4v-4h-4v-8h4v4h4z"
            />
            <path className="fill-office-pot" d="M12 56h16v4h-2v8H14v-8h-2z" />
          </g>
        ) : null}
        <g transform={`translate(${width - 54} 34)`}>
          <path className="fill-office-case" d="M0 0h44v30H0z" />
          <path className="fill-office-case-stand" d="M18 30h8v6h-8zM12 34h20v2H12z" />
          <OfficeScreenGlyph screen={props.screen} />
        </g>
        <path className="fill-office-wood" d={`M2 70h${width - 4}v6H2z`} />
        <path className="fill-office-wood-shade" d={`M6 76h${width - 12}v16H6z`} />
        <path
          className="fill-office-wood-line"
          d={`M6 76h${width - 12}v2H6zM${width - 46} 82h28v2h-28z`}
        />
        {boss ? <path className="fill-office-brass" d="M60 81h28v6H60z" /> : null}
      </svg>
    </span>
  );
}

const deskClassName =
  "group relative flex min-w-0 flex-col items-center rounded-lg px-1 pt-2 pb-3 text-center outline-hidden transition-colors hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** The floor runs on from desk to desk, so it is drawn past the edges of each one. */
const floor = <span aria-hidden className="-mx-1 block h-1.5 self-stretch bg-foreground/12" />;

export function OfficeDesk(props: {
  readonly thread: EnvironmentThreadShell;
  readonly identity: OfficeIdentity;
}) {
  const { thread, identity } = props;
  const gt = useGT();
  const ref = officeThreadRef(thread);
  const localLastVisitedAt = useUiStateStore((state) => state.threadLastVisitedAtById[ref.key]);
  const row = resolveSidebarThreadStatus(
    thread,
    resolveThreadLastVisitedAt(thread.lastVisitedAt, localLastVisitedAt),
    null,
    gt,
  );
  const resting = row.topStatus === null || row.topStatus.icon === "done";
  // A thread at rest can still wait for an answer, and the counts of its room include it.
  const topStatus =
    resting && officeStanding(thread).needsYou
      ? {
          label: gt({ context: "an agent that finished and needs an answer" })`Waiting for you`,
          icon: "input" as const,
          className: "text-warning-foreground",
        }
      : row.topStatus;
  const atRest = officeAtRest(thread);
  const agent = identity.kind === "agent";
  const name =
    agent && identity.number !== null ? `${identity.name} ${identity.number}` : identity.name;
  const doing = agent ? identity.task : (thread.goal?.objective ?? thread.officeAssignment ?? null);
  const customer = agent ? identity.customer : null;
  return (
    <Link
      to="/$environmentId/$threadId"
      params={buildThreadRouteParams(ref.scoped)}
      className={deskClassName}
    >
      <DeskScene rank={agent ? "agent" : "boss"} screen={officeScreenOf(topStatus?.icon)}>
        <span
          className={cn(
            "block",
            atRest && "opacity-55 grayscale group-hover:opacity-100 group-hover:grayscale-0",
          )}
        >
          <OfficeFigure identity={identity} />
        </span>
      </DeskScene>
      {floor}
      <span className="mt-2 flex max-w-full items-baseline gap-1.5">
        <span className={cn("truncate font-semibold text-sm", atRest && "text-secondary-label")}>
          {name}
        </span>
        {identity.kind === "trainer" ? null : (
          <span className="shrink-0 font-mono text-muted-foreground text-xs">
            {gt({ context: "Pokédex number of a species" })`No. ${{
              number: String(identity.species + 1).padStart(3, "0"),
            }}`}
          </span>
        )}
      </span>
      {customer === null ? null : (
        <span className="max-w-full truncate text-secondary-label text-xs">{customer}</span>
      )}
      {doing === null ? null : (
        <span
          className="line-clamp-2 max-w-full text-pretty text-muted-foreground text-xs"
          dir="auto"
        >
          {doing}
        </span>
      )}
      <span className="mt-1 text-xs">
        {topStatus ? (
          <ThreadTopStatusLabel topStatus={topStatus} status={row.status} thread={thread} />
        ) : (
          <span className="text-muted-foreground">
            {gt({ context: "an agent with nothing to do right now" })`Free`}
          </span>
        )}
      </span>
    </Link>
  );
}

/** A desk nobody sits at. Pressing it starts a thread there. */
export function OfficeEmptyDesk(props: {
  readonly rank: OfficeDeskRank;
  readonly label: string;
  readonly hint?: string | undefined;
  readonly onClick: () => void;
}) {
  return (
    <button type="button" onClick={props.onClick} className={cn(deskClassName, "cursor-pointer")}>
      <span className="relative block">
        <span className="block opacity-35 grayscale transition-opacity group-hover:opacity-60">
          <DeskScene rank={props.rank} screen="off" />
        </span>
        <span
          aria-hidden
          className="absolute top-3 left-1/2 flex size-9 -translate-x-1/2 items-center justify-center rounded-full border border-dashed border-foreground/40 bg-background"
        >
          <PlusIcon className="size-4" />
        </span>
      </span>
      {floor}
      <span className="mt-2 font-medium text-sm">{props.label}</span>
      {props.hint === undefined ? null : (
        <span className="text-pretty text-muted-foreground text-xs">{props.hint}</span>
      )}
    </button>
  );
}
