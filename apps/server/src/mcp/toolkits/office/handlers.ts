import { reviewPending } from "../../../orchestration-v2/runNotice.ts";
import {
  officeFollowUps,
  officeWatching,
  officeNeedsDecision,
  officePaused,
} from "@t3tools/shared/officeFollowUps";
import {
  OfficeDepartment,
  OfficeDepartmentId,
  OrchestratorMcpFailure,
  type OrchestrationV2ThreadShell,
} from "@t3tools/contracts";
import {
  type OfficeDepartmentProblem,
  nextOfficeForm,
  officeDepartmentIdFrom,
  officeDepartmentProblem,
  officeLeaveTitle,
  officeRoster,
  officeSpecies,
  resolveOfficeSeat,
  titledOfficeSeats,
} from "@t3tools/shared/officeIdentity";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import * as ThreadCommandExecutor from "../../../orchestration-v2/ThreadCommandExecutor.ts";
import * as ServerSettings from "../../../serverSettings.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { changesOffice, planSeat, readOffice } from "../../office.ts";
import { dispatchFailure, newCommandId, readCaller, unavailable } from "../../threadAccess.ts";
import { OfficeToolkit, type OfficeMember } from "./tools.ts";

const DAY_MS = 86_400_000;

export const memberState = (
  shell: OrchestrationV2ThreadShell,
): (typeof OfficeMember.Type)["state"] => {
  if (shell.pendingRuntimeRequest !== null) return "waiting_for_user";
  if (shell.activeRunId !== null || shell.activityRunStatus != null) return "working";
  if (officeNeedsDecision(shell)) return "waiting_for_user";
  if (officeWatching(shell)) return "watching_pr";
  if (officePaused(shell) || shell.snoozedUntil != null) return "paused";
  if (shell.status === "failed") return "failed";
  return shell.settledOverride === "settled" ? "settled" : "idle";
};

const invalid = (message: string) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message });

const DEPARTMENT_PROBLEMS: Record<OfficeDepartmentProblem, string> = {
  unknown_species: "Species must be one of the first 151 Pokémon, by English name.",
  species_taken: "Another department uses that Pokémon family. Pick one no department uses.",
  name_taken: "Another department has that name.",
};

const decodeDepartment = Schema.decodeUnknownEffect(OfficeDepartment);

export const layer = McpToolAccess.toLayer(OfficeToolkit, {
  t3_office_read: McpToolAccess.reads(({ departmentId }) =>
    Effect.gen(function* () {
      const { threads, caller } = yield* readCaller();
      const { office, shells } = yield* readOffice(threads);
      const now = DateTime.toEpochMillis(yield* DateTime.now);
      const review = officeFollowUps(shells, office.departments, now, performance.timeOrigin).find(
        (group) => group.director.id === caller?.id,
      );
      const reviewIds = new Set(review?.stopped.map((worker) => worker.id));
      const roster = officeRoster(shells, office.departments);
      const team = roster.rooms.find(
        (room) => room.directors.length === 1 && room.directors[0]?.id === caller?.id,
      );
      if (caller && team && (!departmentId || team.department.id === departmentId)) {
        for (const worker of team.workers) {
          if (
            worker.latestRunId &&
            (yield* reviewPending(threads, caller.id, worker.id, worker.latestRunId))
          )
            reviewIds.add(worker.id);
        }
      }
      const member = (shell: OrchestrationV2ThreadShell) => ({
        threadId: shell.id,
        title: shell.title,
        state: memberState(shell),
        ...(reviewIds.has(shell.id) && shell.latestRunId ? { reviewRunId: shell.latestRunId } : {}),
        idleDays: Math.max(0, Math.floor((now - DateTime.toEpochMillis(shell.updatedAt)) / DAY_MS)),
      });
      return {
        leads: roster.leads.map(member),
        departments: roster.rooms
          .filter(({ department }) => departmentId === undefined || department.id === departmentId)
          .map(({ department, directors, workers }) => ({
            ...department,
            directors: directors.map(member),
            workers: workers.map(member),
          })),
        unplaced: departmentId === undefined ? roster.unplaced.map(member) : [],
      };
    }),
  ),
  t3_office_assign: McpToolAccess.writesThreads(
    ({ threadId }) => [threadId],
    ({ threadId, role, ...request }) =>
      Effect.gen(function* () {
        const { threads } = yield* readCaller();
        const { office, shells } = yield* readOffice(threads);
        const current = shells.find((shell) => shell.id === threadId);
        if (current === undefined)
          return yield* new OrchestratorMcpFailure({
            code: "thread_not_found",
            message: "The thread was not found, or it is archived.",
          });
        const plan =
          role === "none"
            ? {
                seat: null,
                title: officeLeaveTitle(current.title),
                parent: null,
                moved: resolveOfficeSeat(current, office.departments) !== null,
              }
            : yield* planSeat({ office, shells, current, request: { ...request, role } });
        yield* threads
          .dispatch({
            type: "thread.office.set",
            commandId: yield* newCommandId(),
            threadId,
            office: plan.seat,
            title: plan.title,
          })
          .pipe(Effect.mapError(dispatchFailure));
        const updated = yield* threads
          .getThreadShell(threadId)
          .pipe(Effect.mapError(dispatchFailure));
        return {
          threadId,
          title: plan.title,
          parentThreadId: updated?.nestedUnderThreadId ?? null,
        };
      }).pipe(changesOffice),
  ),
  t3_office_department: McpToolAccess.writesEnvironment(
    ({ departmentId, remove, ...fields }, check) =>
      Effect.gen(function* () {
        const { threads, scope } = yield* readCaller();
        const executor = yield* ThreadCommandExecutor.ThreadCommandExecutor;
        const settings = yield* ServerSettings.ServerSettingsService;
        return yield* Effect.gen(function* () {
          yield* check;
          const { office, shells } = yield* readOffice(threads);
          const { departments } = office;
          const existing = departments.find(({ id }) => id === departmentId);
          if (departmentId !== undefined && existing === undefined)
            return yield* invalid(
              `No department has that id: ${departments.map(({ id }) => id).join(", ")}.`,
            );
          let next: ReadonlyArray<OfficeDepartment>;
          if (remove === true) {
            if (existing === undefined) return yield* invalid("Pass the departmentId to remove.");
            const room = officeRoster(shells, [existing]).rooms[0];
            const seated = [...(room?.directors ?? []), ...(room?.workers ?? [])];
            if (seated.length > 0)
              return yield* invalid(
                `Preserve the department and its occupied seats: ${seated.map(({ title }) => title).join("; ")}.`,
              );
            next = departments.filter((department) => department !== existing);
            if (next.length === 0)
              return yield* invalid("The office keeps at least one department. Change this one.");
          } else {
            const name = fields.name ?? existing?.name;
            const director = fields.directorSpecies ?? existing?.directorSpecies;
            if (name === undefined || director === undefined)
              return yield* invalid("A new department needs `name` and `directorSpecies`.");
            const worker =
              fields.workerSpecies ??
              (fields.directorSpecies === undefined ? existing?.workerSpecies : undefined) ??
              nextOfficeForm(director);
            const candidate = yield* decodeDepartment({
              id:
                existing?.id ?? OfficeDepartmentId.make(officeDepartmentIdFrom(name, departments)),
              name,
              emoji: fields.emoji ?? existing?.emoji ?? "",
              directorSpecies: officeSpecies(director)?.name ?? director,
              workerSpecies: officeSpecies(worker)?.name ?? worker,
              skills: fields.skills ?? existing?.skills ?? [],
              instructions: fields.instructions ?? existing?.instructions ?? "",
            }).pipe(Effect.mapError((error) => invalid(error.message)));
            const problem = officeDepartmentProblem(candidate, departments);
            if (problem !== null) return yield* invalid(DEPARTMENT_PROBLEMS[problem]);
            if (existing !== undefined)
              for (const { thread, seat } of titledOfficeSeats(shells, departments, existing.id))
                yield* threads
                  .dispatch({
                    type: "thread.office.set",
                    commandId: yield* newCommandId(),
                    threadId: thread.id,
                    office: seat,
                  })
                  .pipe(Effect.mapError(dispatchFailure));
            next =
              existing === undefined
                ? [...departments, candidate]
                : departments.map((department) =>
                    department === existing ? candidate : department,
                  );
          }
          // The turn may have ended, or the thread's modes changed, while this waited for the lock.
          const save = check.pipe(
            Effect.andThen(
              settings
                .updateSettings({ office: { departments: next } })
                .pipe(Effect.mapError(unavailable)),
            ),
          );
          // Only now: the dispatches above take thread locks, which may be the caller's own.
          const saved = yield* scope.thread === undefined
            ? save
            : executor.withLock(scope.thread.threadId, save);
          return { departments: saved.office.departments };
        }).pipe(changesOffice);
      }),
  ),
});
