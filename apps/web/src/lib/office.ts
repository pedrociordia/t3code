import type { EnvironmentId, OfficeDepartment, OfficeSeatRequest } from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  type OfficeIdentity,
  type OfficeSeatPlan,
  officeIdentityOf,
  planOfficeSeat,
  resolveOfficeSeat,
} from "@t3tools/shared/officeIdentity";
import { type M, msg } from "gt-react";

import { appAtomRegistry } from "../rpc/atomRegistry";
import { readThreadShells, useServerConfigs } from "../state/entities";
import { environmentServerConfigsAtom } from "../state/server";

const NO_DEPARTMENTS: ReadonlyArray<OfficeDepartment> = [];

/** The departments of one machine, from every machine's configuration. None where it has no office. */
export const officeDepartmentsIn = (
  configs: ReturnType<typeof useServerConfigs>,
  environmentId: EnvironmentId,
): ReadonlyArray<OfficeDepartment> => {
  const config = configs.get(environmentId);
  // An older server's settings decode with the default departments, but it has no office.
  return config?.environment?.capabilities?.office === true
    ? (config.settings?.office?.departments ?? NO_DEPARTMENTS)
    : NO_DEPARTMENTS;
};

export const readOfficeDepartments = (
  environmentId: EnvironmentId,
): ReadonlyArray<OfficeDepartment> =>
  officeDepartmentsIn(appAtomRegistry.get(environmentServerConfigsAtom), environmentId);

export function useOfficeDepartments(
  environmentId: EnvironmentId | null,
): ReadonlyArray<OfficeDepartment> {
  const configs = useServerConfigs();
  return environmentId === null ? NO_DEPARTMENTS : officeDepartmentsIn(configs, environmentId);
}

const NO_SKILLS: ReadonlyArray<string> = [];

/** The skills the office lead of a machine loads, unless its seat has its own. */
export const useOfficeLeadSkills = (environmentId: EnvironmentId): ReadonlyArray<string> =>
  useServerConfigs().get(environmentId)?.settings?.office?.leadSkills ?? NO_SKILLS;

/** Threads that can hold a seat on this machine: archiving one frees its seat. */
export const officeThreads = (
  threads: ReadonlyArray<EnvironmentThreadShell>,
  environmentId: EnvironmentId | null,
): ReadonlyArray<EnvironmentThreadShell> =>
  threads.filter((thread) => thread.environmentId === environmentId && thread.archivedAt === null);

/** Who a thread is in the office, or null when it is a chat outside it. */
export const officeIdentityOfThread = (
  thread: Pick<EnvironmentThreadShell, "title" | "office">,
  departments: ReadonlyArray<OfficeDepartment>,
): OfficeIdentity | null => officeIdentityOf(thread.title, resolveOfficeSeat(thread, departments));

export const officeDepartmentOfThread = (
  thread: Pick<EnvironmentThreadShell, "title" | "office">,
  departments: ReadonlyArray<OfficeDepartment>,
): OfficeDepartment | null => resolveOfficeSeat(thread, departments)?.department ?? null;

/** Plans a seat against the office as it is now. */
export const planSeat = (
  environmentId: EnvironmentId,
  request: OfficeSeatRequest,
  current?: EnvironmentThreadShell,
  departments = readOfficeDepartments(environmentId),
): OfficeSeatPlan<EnvironmentThreadShell> =>
  planOfficeSeat({
    request,
    departments,
    threads: officeThreads(readThreadShells(), environmentId),
    current,
  });

export const OFFICE_DEPARTMENT_PROBLEMS = {
  unknown_species: msg("Choose a Pokémon."),
  species_taken: msg("Another department uses that Pokémon's family."),
  name_taken: msg("Another department has that name."),
};

export function officeSeatProblemMessage(
  plan: Exclude<OfficeSeatPlan<{ readonly title: string }>, { readonly problem: null }>,
  m: M,
): string {
  switch (plan.problem) {
    case "seat_taken":
      return m(
        msg`${{ title: plan.holder.title }} already has that seat. Continue in that thread.`,
      );
    case "unknown_department":
      return m(msg("Choose a department."));
    case "unknown_species":
      return m(msg("Choose a Pokémon."));
    case "missing_task":
      return m(msg("Say in a few words what this thread will do."));
  }
}
