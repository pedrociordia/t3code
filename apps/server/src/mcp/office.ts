import {
  type OfficeSeatRequest,
  type OfficeSettings,
  OrchestratorMcpFailure,
  type OrchestrationV2ThreadShell,
  type ThreadId,
} from "@t3tools/contracts";
import { planOfficeSeat } from "@t3tools/shared/officeIdentity";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";

import type * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ServerSettings from "../serverSettings.ts";
import { unavailable } from "./threadAccess.ts";

type Threads = Pick<ThreadManagement.ThreadManagementService["Service"], "getShellSnapshot">;

const isOfficeCandidate = (shell: OrchestrationV2ThreadShell) =>
  shell.deletedAt === null && shell.archivedAt === null;

const officeChanges = Semaphore.makeUnsafe(1);

/** Runs alone among the agents that read the office and then change it by what they read. */
export const changesOffice = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  officeChanges.withPermits(1)(effect);

/** The departments and every thread that may hold a seat: archiving a thread vacates it. */
export const readOffice = Effect.fn("mcp.readOffice")(function* (threads: Threads) {
  const settings = yield* ServerSettings.ServerSettingsService;
  const { office } = yield* settings.getSettings.pipe(Effect.mapError(unavailable));
  const snapshot = yield* threads
    .getShellSnapshot({ location: "active" })
    .pipe(Effect.mapError(unavailable));
  return { office, shells: snapshot.threads.filter(isOfficeCandidate) };
});

const invalid = (message: string) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message });

/** Plans a seat, or says what to do instead. One director per department, and one lead. */
export const planSeat = Effect.fn("mcp.planSeat")(function* (input: {
  readonly office: OfficeSettings;
  readonly shells: ReadonlyArray<OrchestrationV2ThreadShell>;
  readonly request: OfficeSeatRequest;
  readonly current?: OrchestrationV2ThreadShell | undefined;
}) {
  const { departments } = input.office;
  const plan = planOfficeSeat({
    request: input.request,
    departments,
    threads: input.shells,
    current: input.current,
  });
  switch (plan.problem) {
    case null:
      return plan;
    case "seat_taken":
      return yield* invalid(
        `That seat is taken by "${plan.holder.title}" (${plan.holder.id}). Continue there with t3_thread_send. Keep the existing seat and its history.`,
      );
    case "unknown_department":
      return yield* invalid(
        `Pass a departmentId: ${departments.map(({ id }) => id).join(", ")}. Add one with t3_office_department.`,
      );
    case "unknown_species":
      return yield* invalid("`species` must be one of the first 151 Pokémon, by English name.");
    case "missing_task":
      return yield* invalid("A worker needs a `task` of a few words.");
  }
});

/** Best effort: a seat still stands when its thread cannot be listed under its superior. */
export const answerTo = (
  threads: Pick<ThreadManagement.ThreadManagementService["Service"], "dispatch">,
  input: Pick<
    Extract<
      Parameters<ThreadManagement.ThreadManagementService["Service"]["dispatch"]>[0],
      { readonly type: "thread.nest.set" }
    >,
    "commandId"
  > & { readonly threadId: ThreadId; readonly parentThreadId: ThreadId | null },
) =>
  threads.dispatch({ type: "thread.nest.set", ...input }).pipe(
    Effect.as(true),
    Effect.orElseSucceed(() => false),
  );
