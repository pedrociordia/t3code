import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type {
  EnvironmentId,
  OfficeDepartment,
  OfficeDepartmentId,
  OfficeSeatRequest,
} from "@t3tools/contracts";
import {
  OFFICE_LEAD_NAME,
  officeIdentityOf,
  officeDirectorTitle,
  officeRoster,
  type OfficeRoom,
} from "@t3tools/shared/officeIdentity";
import { T, useGT } from "gt-react";
import { Building2Icon, PencilIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { isElectron } from "~/env";
import { useHandleNewThread } from "../../hooks/useHandleNewThread";
import { officeDepartmentsIn, officeIdentityOfThread, officeThreads } from "../../lib/office";
import { cn } from "../../lib/utils";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { projectIconTintClassName } from "../../projectIconColors";
import {
  useAllEnvironmentShellsBootstrapped,
  useProjects,
  useQuietThreadShells,
  useServerConfigs,
} from "../../state/entities";
import { useEnvironments, usePrimaryEnvironmentId } from "../../state/environments";
import { officeTint } from "../sidebar/OfficeAvatar";
import { PokedexLensGlass, PokedexLights } from "../sidebar/PokedexCasing";
import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SidebarInset } from "../ui/sidebar";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { OfficeDepartmentDialog } from "./OfficeDepartmentDialog";
import { OfficeDesk, OfficeEmptyDesk } from "./OfficeDesk";
import { officeHeadcount, officeRank } from "./officePage.logic";
import { openOfficeSeatDialog, type OfficeSeatChoice } from "./OfficeSeatDialog";

/** The window every room has, with the sky of the theme outside. */
function RoomWindow() {
  return (
    <svg aria-hidden viewBox="0 0 64 36" className="h-9 w-16 shrink-0" shapeRendering="crispEdges">
      <path className="fill-office-frame" d="M0 0h64v36H0z" />
      <path className="fill-office-sky" d="M3 3h28v27H3zM33 3h28v27H33z" />
      <path className="fill-office-cloud" d="M6 20h12v-4h8v4h5v4H6zM38 14h8v-4h8v4h4v4H38z" />
      <path className="fill-office-sun" d="M10 6h6v6h-6z" />
      <path
        className="fill-office-star"
        d="M24 8h1v1h-1zM40 6h1v1h-1zM52 22h1v1h-1zM20 26h1v1h-1z"
      />
      <path className="fill-office-sill" d="M0 32h64v4H0z" />
    </svg>
  );
}

function Headcount(props: {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly everyone?: boolean;
}) {
  const gt = useGT();
  const { people, working, needsYou } = officeHeadcount(props.threads);
  const counts = [
    {
      key: "people",
      value: people,
      label: props.everyone
        ? gt({ context: "follows how many agents the whole office has" })`in the office`
        : gt({ context: "follows how many agents a department has" })`in the room`,
      className: "text-foreground",
    },
    {
      key: "working",
      value: working,
      label: gt({ context: "follows how many agents are busy" })`working`,
      className: "text-info-foreground",
    },
    {
      key: "needs",
      value: needsYou,
      label: gt({ context: "follows how many agents wait for the user" })`waiting for you`,
      className: "text-warning-foreground",
    },
  ];
  return (
    <ul className="flex flex-wrap items-baseline gap-x-3 text-muted-foreground text-xs">
      {counts
        .filter(({ key, value }) => key === "people" || value > 0)
        .map(({ key, value, label, className }) => (
          <li key={key}>
            <span className={cn("font-semibold tabular-nums", className)}>{value}</span> {label}
          </li>
        ))}
    </ul>
  );
}

const roomElementId = (id: OfficeDepartmentId) => `office-room-${id}`;

/** The screen on Ash's wall: every department at a glance, and the way to its room. */
function StatusBoard(props: { readonly rooms: ReadonlyArray<OfficeRoom<EnvironmentThreadShell>> }) {
  const gt = useGT();
  const everyone = officeHeadcount(
    props.rooms.flatMap(({ directors, workers }) => [...directors, ...workers]),
  );
  return (
    <div className="rounded-xl border-pokedex-shade border-b-4 bg-pokedex-shell p-2.5">
      <div className="flex items-center gap-2.5 pb-2">
        <PokedexLensGlass />
        <PokedexLights needsYou={everyone.needsYou > 0} working={everyone.working > 0} />
      </div>
      <ul
        aria-label={gt`Departments`}
        className="rounded-md border-2 border-pokedex-shade bg-office-glass p-1.5 font-mono text-office-phosphor text-xs grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-x-3"
      >
        {props.rooms.map(({ department, directors, workers }) => {
          const { people, working, needsYou } = officeHeadcount([...directors, ...workers]);
          return (
            <li key={department.id}>
              <button
                type="button"
                className="flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-sm px-2 text-left outline-hidden hover:bg-office-phosphor/12 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-office-phosphor"
                onClick={() => {
                  const element = document.getElementById(roomElementId(department.id));
                  element?.scrollIntoView({ block: "start" });
                  element?.focus({ preventScroll: true });
                }}
              >
                <span className="min-w-0 flex-1 truncate">
                  {`${department.emoji} ${department.name}`.trim()}
                </span>
                <span
                  className={cn(
                    "shrink-0 tabular-nums",
                    needsYou > 0 ? "text-office-brass" : people === 0 && "opacity-70",
                  )}
                >
                  {needsYou > 0
                    ? gt`${{ count: needsYou }} waiting for you`
                    : working > 0
                      ? gt`${{ count: working }} working`
                      : people > 0
                        ? gt({ context: "nobody in this department is working" })`All free`
                        : gt({ context: "a department without agents" })`Empty`}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Room(props: {
  readonly id?: string;
  readonly everyone?: boolean;
  readonly tintClassName: string;
  readonly title: string;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly action?: ReactNode;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  return (
    <section
      id={props.id}
      tabIndex={props.id === undefined ? undefined : -1}
      aria-label={props.title}
      className={cn(
        "relative isolate scroll-mt-4 overflow-hidden rounded-xl border bg-card outline-hidden before:absolute before:inset-0 before:-z-10",
        props.tintClassName,
        props.className,
      )}
    >
      <header className="flex items-center gap-3 border-foreground/10 border-b px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-semibold text-base">{props.title}</h2>
          <Headcount threads={props.threads} everyone={props.everyone ?? false} />
        </div>
        {props.action}
        <RoomWindow />
      </header>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-y-2 p-2 *:min-w-0 *:*:w-full">
        {props.children}
      </ul>
    </section>
  );
}

const byRankThenNumber = (departments: ReadonlyArray<OfficeDepartment>) => {
  const numberOf = (thread: EnvironmentThreadShell) => {
    const identity = officeIdentityOfThread(thread, departments);
    return identity?.kind === "agent" ? (identity.number ?? Infinity) : 0;
  };
  return (left: EnvironmentThreadShell, right: EnvironmentThreadShell) =>
    officeRank(left) - officeRank(right) || numberOf(left) - numberOf(right) || 0;
};

export function OfficePage() {
  const gt = useGT();
  const configs = useServerConfigs();
  const projects = useProjects();
  const shells = useQuietThreadShells();
  const ready = useAllEnvironmentShellsBootstrapped();
  const { environments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const { defaultProjectRef, handleNewThread } = useHandleNewThread();
  const [picked, setPicked] = useState<EnvironmentId | null>(null);
  const [editing, setEditing] = useState<OfficeDepartment | null>(null);

  const offices = environments.filter(
    ({ environmentId }) => officeDepartmentsIn(configs, environmentId).length > 0,
  );
  const office =
    offices.find(({ environmentId }) => environmentId === picked) ??
    offices.find(({ environmentId }) => environmentId === primaryEnvironmentId) ??
    offices[0];
  const environmentId = office?.environmentId ?? null;
  const departments = environmentId === null ? [] : officeDepartmentsIn(configs, environmentId);
  const threads = officeThreads(shells, environmentId).toSorted(byRankThenNumber(departments));
  const roster = officeRoster(threads, departments);
  const seated = [
    ...roster.leads,
    ...roster.rooms.flatMap(({ directors, workers }) => [...directors, ...workers]),
    ...roster.unplaced,
  ];

  /** New threads start in the project of whoever they answer to. */
  const startThread = (seat: OfficeSeatRequest | null, superior?: EnvironmentThreadShell) => {
    const near = superior ?? roster.leads[0];
    const fallback =
      defaultProjectRef?.environmentId === environmentId
        ? defaultProjectRef
        : projects
            .filter((project) => project.environmentId === environmentId && !project.archivedAt)
            .map((project) => scopeProjectRef(project.environmentId, project.id))[0];
    const projectRef = near ? scopeProjectRef(near.environmentId, near.projectId) : fallback;
    if (!projectRef) {
      toastManager.add({ type: "warning", title: gt`Add a project before you open the office` });
      return;
    }
    void handleNewThread(projectRef, seat === null ? undefined : { office: seat });
  };
  const chooseSeat = (
    choice: OfficeSeatChoice,
    seat?: OfficeSeatRequest,
    superior?: EnvironmentThreadShell,
  ) => {
    if (environmentId === null) return;
    openOfficeSeatDialog({
      kind: "draft",
      environmentId,
      choice,
      seat,
      onChoose: (chosen) => startThread(chosen, superior),
    });
  };
  const desk = (thread: EnvironmentThreadShell) => {
    const identity = officeIdentityOfThread(thread, departments);
    return identity === null ? null : (
      <li key={thread.id}>
        <OfficeDesk thread={thread} identity={identity} />
      </li>
    );
  };

  const room = ({ department, directors, workers }: OfficeRoom<EnvironmentThreadShell>) => {
    const { id } = department;
    const identity = officeIdentityOf(officeDirectorTitle(department), {
      role: "director",
      department,
    });
    return (
      <div key={id} className="break-inside-avoid pb-4">
        <Room
          id={roomElementId(id)}
          tintClassName={identity === null ? "" : projectIconTintClassName(officeTint(identity))}
          title={`${department.emoji} ${department.name}`.trim()}
          threads={[...directors, ...workers]}
          action={
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={gt`Edit ${{ department: department.name }}`}
                    onClick={() => setEditing(department)}
                  />
                }
              >
                <PencilIcon />
              </TooltipTrigger>
              <TooltipPopup>
                <T>Edit department</T>
              </TooltipPopup>
            </Tooltip>
          }
        >
          {directors.length > 0 ? (
            directors.map(desk)
          ) : (
            <li>
              <OfficeEmptyDesk
                rank="boss"
                label={gt`Director`}
                hint={gt`Nobody runs this department yet`}
                onClick={() => startThread({ role: "director", departmentId: id })}
              />
            </li>
          )}
          {workers.map(desk)}
          <li>
            <OfficeEmptyDesk
              rank="agent"
              label={gt`New worker`}
              onClick={() =>
                chooseSeat("worker", { role: "worker", departmentId: id }, directors[0])
              }
            />
          </li>
        </Room>
      </div>
    );
  };

  return (
    <SidebarInset
      {...workspaceAreaProps("office", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="border-b">
          <WorkspaceBreadcrumb ariaLabel={gt`Office breadcrumb`} className="flex-1">
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">
                <T>Office</T>
              </h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          {office !== undefined && offices.length > 1 ? (
            <Select
              value={office.environmentId}
              onValueChange={(value) => {
                if (value !== null) setPicked(value);
              }}
            >
              <SelectTrigger
                size="sm"
                className="w-auto max-w-72"
                aria-label={gt({ context: "a PolarDex server to pick" })`Environment`}
              >
                <SelectValue>{office.label}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {offices.map((option) => (
                  <SelectItem key={option.environmentId} value={option.environmentId}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          ) : null}
          {office === undefined ? null : (
            <Button size="sm" variant="outline" onClick={() => chooseSeat("department")}>
              <Building2Icon />
              <T>New department</T>
            </Button>
          )}
        </WorkspacePageHeader>
        {office === undefined ? (
          ready ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>
                  <T>No office here yet</T>
                </EmptyTitle>
                <EmptyDescription>
                  <T>Connect to a computer that runs this version to see its office.</T>
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="flex flex-1 items-center justify-center">
              <Spinner aria-label={gt`Loading the office`} />
            </div>
          )
        ) : (
          <div className="@container min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
            <div className="mx-auto flex w-full max-w-[100rem] flex-col gap-4 p-4 @3xl:p-6">
              <Room
                tintClassName={projectIconTintClassName("sky")}
                title={gt({ context: "the room of whoever runs the office" })`Head office`}
                threads={seated}
                everyone
              >
                {roster.leads.length > 0 ? (
                  roster.leads.map(desk)
                ) : (
                  <li>
                    <OfficeEmptyDesk
                      rank="boss"
                      label={OFFICE_LEAD_NAME}
                      hint={gt`Coordinates every director`}
                      onClick={() => startThread({ role: "lead" })}
                    />
                  </li>
                )}
                <li className="col-span-full self-center p-2 @3xl:col-start-2 @3xl:-col-end-1">
                  <StatusBoard rooms={roster.rooms} />
                </li>
                {roster.unplaced.map(desk)}
              </Room>
              <div className="gap-4 @3xl:columns-2 @7xl:columns-3">{roster.rooms.map(room)}</div>
            </div>
          </div>
        )}
      </div>
      {editing === null || environmentId === null ? null : (
        <OfficeDepartmentDialog
          key={editing.id}
          environmentId={environmentId}
          department={editing}
          seated={
            roster.rooms
              .filter(({ department }) => department.id === editing.id)
              .flatMap(({ directors, workers }) => [...directors, ...workers]).length
          }
          close={() => setEditing(null)}
        />
      )}
    </SidebarInset>
  );
}
