import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { OfficeSeatRequest } from "@t3tools/contracts";
import { resolveOfficeSeat } from "@t3tools/shared/officeIdentity";
import { useGT } from "gt-react";

import { useStableCallback } from "../../hooks/useStableCallback";
import { planSeat, readOfficeDepartments } from "../../lib/office";
import { readThreadShell } from "../../state/entities";
import { useSeatThread } from "../office/useSeatThread";
import { toastManager } from "../ui/toast";

/**
 * The desk a thread takes when it is let go over a department: its next worker, under its
 * director. Null where nothing would change, and for a director or the lead, whose seats are
 * chosen in the dialog.
 */
export function resolveOfficeDrop(
  thread: EnvironmentThreadShell,
  point: { readonly x: number; readonly y: number },
) {
  const directorKey = document
    .elementFromPoint(point.x, point.y)
    ?.closest<HTMLElement>("[data-office-director]")?.dataset.officeDirector;
  const directorRef = directorKey === undefined ? null : parseScopedThreadKey(directorKey);
  const director = directorRef && readThreadShell(directorRef);
  if (
    directorKey === undefined ||
    !director ||
    director.environmentId !== thread.environmentId ||
    thread.archivedAt !== null
  ) {
    return null;
  }
  const departments = readOfficeDepartments(thread.environmentId);
  const department = resolveOfficeSeat(director, departments)?.department;
  const seat = resolveOfficeSeat(thread, departments);
  if (!department || (seat !== null && seat.role !== "worker")) return null;
  if (seat?.department?.id === department.id) return null;
  const request: OfficeSeatRequest = { role: "worker", departmentId: department.id };
  const plan = planSeat(thread.environmentId, request, thread, departments);
  const row = document.querySelector<HTMLElement>(
    `[data-thread-item="${CSS.escape(directorKey)}"][data-office-director]`,
  );
  return plan.problem === null && row !== null
    ? { row, thread, directorKey, department, request, title: plan.title }
    : null;
}

/** Seats a dropped thread, opens the department it landed in and offers the way back. */
export function useSeatDroppedThread(openDepartment: (directorKey: string) => void) {
  const gt = useGT();
  const { seatThread, restoreSeat } = useSeatThread();
  return useStableCallback(async (drop: NonNullable<ReturnType<typeof resolveOfficeDrop>>) => {
    if (!(await seatThread(drop.thread, drop.request))) return;
    openDepartment(drop.directorKey);
    toastManager.add({
      type: "success",
      title: gt`Now in ${{ department: drop.department.name }}`,
      description: drop.title,
      timeout: 8000,
      actionProps: { children: gt`Undo`, onClick: () => void restoreSeat(drop.thread) },
    });
  });
}
