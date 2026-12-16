import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { OfficeDepartment, OfficeSeatRequest, ThreadId } from "@t3tools/contracts";
import { officeLeaveTitle, resolveOfficeSeat } from "@t3tools/shared/officeIdentity";
import { useGT, useMessages } from "gt-react";

import { useStableCallback } from "../../hooks/useStableCallback";
import { officeSeatProblemMessage, planSeat, readOfficeDepartments } from "../../lib/office";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { toastManager } from "../ui/toast";

/**
 * Gives a thread a seat, or takes it out of the office with null: its title, portrait and place in
 * the sidebar follow. Each resolves to false when the seat did not change, after saying why.
 */
export function useSeatThread() {
  const gt = useGT();
  const m = useMessages();
  const setOffice = useOrchestrationCommand(threadEnvironment.setOffice, { reportFailure: false });
  const setNest = useOrchestrationCommand(threadEnvironment.setNest, { reportFailure: false });

  const apply = async (
    { environmentId, id }: EnvironmentThreadShell,
    next: Pick<EnvironmentThreadShell, "office" | "title">,
    nest: { readonly parentThreadId: ThreadId | null } | null,
  ) => {
    const saved = await setOffice({
      environmentId,
      input: { threadId: id, office: next.office ?? null, title: next.title },
    });
    if (saved._tag === "Failure") {
      if (!isAtomCommandInterrupted(saved)) {
        toastManager.add({
          type: "error",
          title: gt`Could not change the seat`,
          description:
            thrownErrorMessage(squashAtomCommandFailure(saved), m) ??
            gt`Check the connection and try again.`,
        });
      }
      return false;
    }
    if (nest === null) return true;
    const nested = await setNest({ environmentId, input: { threadId: id, ...nest } });
    if (nested._tag === "Failure" && !isAtomCommandInterrupted(nested)) {
      toastManager.add({
        type: "error",
        title: gt`Could not move the thread`,
        description:
          thrownErrorMessage(squashAtomCommandFailure(nested), m) ?? gt`An error occurred.`,
      });
    }
    return true;
  };

  const seatThread = useStableCallback(
    (
      current: EnvironmentThreadShell,
      seat: OfficeSeatRequest | null,
      knownDepartments?: ReadonlyArray<OfficeDepartment>,
    ): Promise<boolean> => {
      const departments = knownDepartments ?? readOfficeDepartments(current.environmentId);
      const plan =
        seat === null ? null : planSeat(current.environmentId, seat, current, departments);
      if (plan !== null && plan.problem !== null) {
        toastManager.add({
          type: "warning",
          title: gt`Choose another seat`,
          description: officeSeatProblemMessage(plan, m),
        });
        return Promise.resolve(false);
      }
      const parentThreadId = plan?.parent?.id ?? null;
      const moved = plan?.moved ?? resolveOfficeSeat(current, departments) !== null;
      return apply(
        current,
        { office: plan?.seat ?? null, title: plan?.title ?? officeLeaveTitle(current.title) },
        moved && parentThreadId !== (current.nestedUnderThreadId ?? null)
          ? { parentThreadId }
          : null,
      );
    },
  );
  /** Puts back the title, seat and place the thread had. */
  const restoreSeat = useStableCallback((previous: EnvironmentThreadShell) =>
    apply(previous, previous, { parentThreadId: previous.nestedUnderThreadId ?? null }),
  );
  return { seatThread, restoreSeat };
}
