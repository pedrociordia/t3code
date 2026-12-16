import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  type EnvironmentId,
  type OfficeDepartment,
  OfficeDepartmentId,
  type OfficeSeatRequest,
} from "@t3tools/contracts";
import {
  type OfficeIdentity,
  officeIdentityOf,
  officeLeaveTitle,
  officeRoster,
  resolveOfficeSeat,
} from "@t3tools/shared/officeIdentity";
import { T, useGT, useMessages } from "gt-react";
import { Building2Icon } from "lucide-react";
import { useState } from "react";
import { create } from "zustand";

import { useUpdateEnvironmentSettings } from "../../hooks/useSettings";
import {
  OFFICE_DEPARTMENT_PROBLEMS,
  officeIdentityOfThread,
  officeSeatProblemMessage,
  officeThreads,
  planSeat,
  readOfficeDepartments,
  useOfficeDepartments,
  useOfficeLeadSkills,
} from "../../lib/office";
import { randomUUID } from "../../lib/utils";
import { readThreadShells } from "../../state/entities";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { DialogWindow } from "../DialogWindow";
import { OfficeAvatar } from "../sidebar/OfficeAvatar";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Radio, RadioGroup } from "../ui/radio-group";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { toastManager } from "../ui/toast";
import {
  OfficeDepartmentFields,
  officeDepartmentDraft,
  readOfficeDepartmentDraft,
} from "./OfficeDepartmentFields";
import { OfficeSkillsPicker } from "./OfficeSkillsPicker";
import { OfficeSpeciesPicker } from "./OfficeSpeciesPicker";

export type OfficeSeatChoice = OfficeSeatRequest["role"] | "department" | "chat";

type Request =
  | { readonly kind: "thread"; readonly thread: EnvironmentThreadShell }
  | {
      readonly kind: "draft";
      readonly environmentId: EnvironmentId;
      readonly choice: OfficeSeatChoice;
      readonly seat?: OfficeSeatRequest | undefined;
      /** Null starts the thread as a chat outside the office. */
      readonly onChoose: (seat: OfficeSeatRequest | null) => void;
    };

const useRequest = create<{ request: (Request & { key: string }) | null }>(() => ({
  request: null,
}));

export function openOfficeSeatDialog(request: Request) {
  useRequest.setState({ request: { ...request, key: randomUUID() } });
}

export function OfficeSeatDialogHost() {
  const request = useRequest((state) => state.request);
  if (!request) return null;
  const close = () => {
    if (useRequest.getState().request === request) useRequest.setState({ request: null });
  };
  return (
    <DialogWindow key={request.key} onWindowClosed={close}>
      <OfficeSeatDialog request={request} close={close} />
    </DialogWindow>
  );
}

const NO_REQUEST: Partial<OfficeSeatRequest> = {};
const LEAD_AREA = { id: OfficeDepartmentId.make("lead"), name: "", instructions: "" };

/** What the form starts from: the thread's seat, or the one picked for the draft. */
function initialSeat(request: Request, departments: ReadonlyArray<OfficeDepartment>) {
  if (request.kind === "draft") {
    const seat = request.seat ?? NO_REQUEST;
    return {
      choice: request.choice,
      departmentId: seat.departmentId,
      species: seat.species,
      task: seat.task ?? "",
      customer: seat.customer ?? "",
      skills: seat.skills ?? null,
    };
  }
  const seat = resolveOfficeSeat(request.thread, departments);
  const identity = officeIdentityOfThread(request.thread, departments);
  return {
    choice: (seat?.role ?? "worker") as OfficeSeatChoice,
    departmentId: seat?.department?.id,
    species: identity === null || identity.kind === "trainer" ? undefined : identity.name,
    task: identity?.kind === "agent" ? identity.task : seat === null ? request.thread.title : "",
    customer: identity?.kind === "agent" ? (identity.customer ?? "") : "",
    skills: request.thread.office?.skills ?? null,
  };
}

function OfficeSeatDialog({ request, close }: { request: Request; close: () => void }) {
  const gt = useGT();
  const m = useMessages();
  const thread = request.kind === "thread" ? request.thread : undefined;
  const environmentId =
    request.kind === "thread" ? request.thread.environmentId : request.environmentId;
  const departments = useOfficeDepartments(environmentId);
  const leadSkills = useOfficeLeadSkills(environmentId);
  const updateSettings = useUpdateEnvironmentSettings(environmentId);
  const setOffice = useOrchestrationCommand(threadEnvironment.setOffice, { reportFailure: false });
  const setNest = useOrchestrationCommand(threadEnvironment.setNest, { reportFailure: false });
  const [others] = useState(() =>
    officeThreads(readThreadShells(), environmentId).filter((other) => other.id !== thread?.id),
  );
  const [initial] = useState(() => initialSeat(request, departments));
  const [choice, setChoice] = useState(initial.choice);
  const roster = officeRoster(others, departments);
  const vacant = (id: string) =>
    roster.rooms.some((room) => room.department.id === id && room.directors.length === 0);
  const [picked, setPicked] = useState<string | undefined>(initial.departmentId);
  const [species, setSpecies] = useState(initial.species);
  const [task, setTask] = useState(initial.task);
  const [customer, setCustomer] = useState(initial.customer);
  /** Null follows the department, or what every lead loads. */
  const [ownSkills, setOwnSkills] = useState(initial.skills);
  const [draft, setDraft] = useState(() => officeDepartmentDraft(departments));
  const [busy, setBusy] = useState(false);

  const department =
    departments.find(({ id }) => id === picked && (choice !== "director" || vacant(id))) ??
    departments.find(({ id }) => choice !== "director" || vacant(id));
  const added = choice === "department" ? readOfficeDepartmentDraft(draft, departments) : null;
  const defaultSpecies =
    choice === "director" ? department?.directorSpecies : department?.workerSpecies;
  const chosenSpecies = species ?? defaultSpecies;
  const sharedSkills = choice === "lead" ? leadSkills : (department?.skills ?? []);
  const skillsArea = choice === "lead" ? LEAD_AREA : department;

  const seat: OfficeSeatRequest | null =
    choice === "chat"
      ? null
      : choice === "lead"
        ? { role: "lead", skills: ownSkills }
        : choice === "department"
          ? { role: "director", departmentId: added?.department.id }
          : {
              role: choice,
              departmentId: department?.id,
              species: chosenSpecies,
              skills: ownSkills,
              ...(choice === "worker" ? { task: task.trim(), customer: customer.trim() } : {}),
            };
  const nextDepartments = added === null ? departments : [...departments, added.department];
  const plan = seat === null ? null : planSeat(environmentId, seat, thread, nextDepartments);
  const missingTask = choice === "worker" && task.trim() === "";
  const problem =
    added?.problem != null
      ? m(OFFICE_DEPARTMENT_PROBLEMS[added.problem])
      : plan !== null && plan.problem !== null && !missingTask
        ? officeSeatProblemMessage(plan, m)
        : null;
  const ready =
    problem === null && !missingTask && (added === null || added.department.name !== "");
  const identity: OfficeIdentity | null =
    plan === null || plan.problem !== null || !ready
      ? null
      : officeIdentityOf(
          plan.title,
          resolveOfficeSeat({ title: plan.title, office: plan.seat }, nextDepartments),
        );

  const seatThread = async (current: EnvironmentThreadShell) => {
    // Plan again: the office may have changed while the dialog was open.
    const latest = seat === null ? null : planSeat(environmentId, seat, current, nextDepartments);
    if (latest !== null && latest.problem !== null) {
      setBusy(false);
      toastManager.add({
        type: "warning",
        title: gt`Choose another seat`,
        description: officeSeatProblemMessage(latest, m),
      });
      return;
    }
    const saved = await setOffice({
      environmentId,
      input: {
        threadId: current.id,
        office: latest?.seat ?? null,
        title: latest?.title ?? officeLeaveTitle(current.title),
      },
    });
    if (saved._tag === "Failure") {
      setBusy(false);
      if (isAtomCommandInterrupted(saved)) return;
      toastManager.add({
        type: "error",
        title: gt`Could not change the seat`,
        description:
          thrownErrorMessage(squashAtomCommandFailure(saved), m) ??
          gt`Check the connection and try again.`,
      });
      return;
    }
    const parentThreadId = latest?.parent?.id ?? null;
    const moved = latest?.moved ?? resolveOfficeSeat(current, departments) !== null;
    if (moved && parentThreadId !== (current.nestedUnderThreadId ?? null)) {
      const nested = await setNest({
        environmentId,
        input: { threadId: current.id, parentThreadId },
      });
      if (nested._tag === "Failure" && !isAtomCommandInterrupted(nested)) {
        toastManager.add({
          type: "error",
          title: gt`Could not move the thread`,
          description:
            thrownErrorMessage(squashAtomCommandFailure(nested), m) ?? gt`An error occurred.`,
        });
      }
    }
    close();
  };
  const commit = () => {
    if (request.kind === "thread") return void seatThread(request.thread);
    request.onChoose(seat);
    close();
  };
  const submit = () => {
    if (busy || !ready) return;
    setBusy(true);
    if (added === null) return commit();
    updateSettings(
      // Read again: an agent may have changed the departments while the dialog was open.
      { office: { departments: [...readOfficeDepartments(environmentId), added.department] } },
      {
        onSaved: () => {
          // If seating the thread fails now, the form offers the department it just made.
          setPicked(added.department.id);
          setSpecies(undefined);
          setChoice("director");
          commit();
        },
        onFailed: () => setBusy(false),
      },
    );
  };

  const choices: ReadonlyArray<{
    readonly value: OfficeSeatChoice;
    readonly label: string;
    readonly hint: string;
    readonly disabled?: boolean;
  }> = [
    { value: "worker", label: gt`Worker`, hint: gt`Does one job for a department` },
    {
      value: "director",
      label: gt`Department director`,
      hint: departments.some(({ id }) => vacant(id))
        ? gt`Runs a department and its workers`
        : gt`Every department has one`,
      disabled: !departments.some(({ id }) => vacant(id)),
    },
    {
      value: "department",
      label: gt`New department`,
      hint: gt`Creates it and starts its director`,
    },
    {
      value: "lead",
      label: gt`Office lead`,
      hint: roster.leads.length === 0 ? gt`Coordinates every director` : gt`The office has one`,
      disabled: roster.leads.length > 0,
    },
    { value: "chat", label: gt`Plain chat`, hint: gt`Stays outside the office` },
  ];

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogPopup className="sm:max-w-xl">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              <span className="flex items-center gap-2">
                <Building2Icon className="size-4" />
                {thread === undefined ? <T>Choose a seat</T> : <T>Change seat</T>}
              </span>
            </DialogTitle>
            <DialogDescription>
              <T>The seat sets the thread's name, portrait, instructions and skills.</T>
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="flex flex-col gap-5">
              <RadioGroup
                aria-label={gt`Seat`}
                value={choice}
                onValueChange={(value) => {
                  setChoice(value as OfficeSeatChoice);
                  setSpecies(value === initial.choice ? initial.species : undefined);
                  setOwnSkills(value === initial.choice ? initial.skills : null);
                }}
              >
                <div className="grid gap-2 sm:grid-cols-2">
                  {choices.map((option) => (
                    <label
                      key={option.value}
                      className="flex min-h-11 cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-sm hover:bg-accent/50 has-data-checked:border-primary has-data-checked:bg-accent/50 has-data-disabled:cursor-not-allowed has-data-disabled:text-muted-foreground"
                    >
                      <Radio className="mt-0.5" value={option.value} disabled={option.disabled} />
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="font-medium">{option.label}</span>
                        <span className="text-muted-foreground text-xs">{option.hint}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </RadioGroup>
              {choice === "department" ? (
                <OfficeDepartmentFields
                  environmentId={environmentId}
                  draft={draft}
                  departments={departments}
                  onChange={setDraft}
                />
              ) : null}
              {choice === "worker" || choice === "director" ? (
                <>
                  {choice === "worker" ? (
                    <div className="flex flex-col gap-3 sm:flex-row sm:gap-2">
                      <Label className="min-w-0 flex-2 flex-col items-stretch">
                        {gt`What it will do`}
                        <Input
                          dir="auto"
                          autoFocus
                          maxLength={80}
                          value={task}
                          onChange={(event) => setTask(event.target.value)}
                        />
                      </Label>
                      <Label className="min-w-0 flex-1 flex-col items-stretch">
                        {gt`Client (optional)`}
                        <Input
                          dir="auto"
                          maxLength={40}
                          value={customer}
                          onChange={(event) => setCustomer(event.target.value)}
                        />
                      </Label>
                    </div>
                  ) : null}
                  <Label className="flex-col items-stretch">
                    {gt`Department`}
                    <Select
                      value={department?.id ?? null}
                      onValueChange={(value) => {
                        if (value === null) return;
                        setPicked(value);
                        setSpecies(undefined);
                        setOwnSkills(value === initial.departmentId ? initial.skills : null);
                      }}
                    >
                      <SelectTrigger aria-label={gt`Department`}>
                        <SelectValue>
                          {department === undefined
                            ? gt`Choose a department.`
                            : `${department.emoji} ${department.name}`.trim()}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectPopup>
                        {departments.map(({ id, emoji, name }) => (
                          <SelectItem
                            key={id}
                            value={id}
                            label={name}
                            disabled={choice === "director" && !vacant(id)}
                          >
                            {`${emoji} ${name}`.trim()}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </Label>
                </>
              ) : null}
              {skillsArea === undefined || choice === "department" || choice === "chat" ? null : (
                <OfficeSkillsPicker
                  key={`skills:${choice}:${skillsArea.id}`}
                  environmentId={environmentId}
                  department={skillsArea}
                  hint={
                    ownSkills !== null ? (
                      <Button
                        type="button"
                        size="xs"
                        variant="link"
                        onClick={() => setOwnSkills(null)}
                      >
                        {choice === "lead"
                          ? gt`Go back to the usual ones`
                          : gt`Go back to the department's`}
                      </Button>
                    ) : choice === "lead" ? (
                      gt`The usual ones of the office lead.`
                    ) : (
                      gt`The department's. Change them for this seat only.`
                    )
                  }
                  value={ownSkills ?? sharedSkills}
                  onChange={(next) =>
                    setOwnSkills(
                      next.length === sharedSkills.length &&
                        next.every((skill) => sharedSkills.includes(skill))
                        ? null
                        : next,
                    )
                  }
                />
              )}
              {(choice !== "worker" && choice !== "director") ||
              department === undefined ||
              chosenSpecies === undefined ? null : (
                <OfficeSpeciesPicker
                  key={`species:${choice}:${department.id}`}
                  label={gt`Pokémon`}
                  value={chosenSpecies}
                  family={department.directorSpecies}
                  onChange={setSpecies}
                />
              )}
              <div aria-live="polite" className="min-h-10">
                {problem !== null ? (
                  <p className="text-destructive-foreground text-sm">{problem}</p>
                ) : identity === null || plan === null || plan.problem !== null ? null : (
                  <div className="flex items-center gap-3 rounded-lg bg-muted/50 p-3">
                    <OfficeAvatar identity={identity} size={40} />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate font-medium text-sm">{plan.title}</span>
                      <span className="truncate text-muted-foreground text-xs">
                        {plan.parent === null
                          ? gt`Answers to you`
                          : gt`Answers to ${{ title: plan.parent.title }}`}
                      </span>
                    </span>
                  </div>
                )}
              </div>
            </div>
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={close}>
              <T>Cancel</T>
            </Button>
            <Button type="submit" disabled={busy || !ready}>
              {thread !== undefined
                ? gt`Save`
                : choice === "department"
                  ? gt`Create department`
                  : gt`Use this seat`}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
