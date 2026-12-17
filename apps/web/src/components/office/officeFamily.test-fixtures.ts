import { presentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  EnvironmentId,
  MessageId,
  ProjectId,
  RunId,
  ThreadId,
  type OrchestrationV2ThreadShell,
} from "@t3tools/contracts";

import { DateTime } from "effect";
import { makeThreadFixture } from "../../test-fixtures";

// A provider copies the seat and sidebar nesting of the worker who launched it.
// The two assigned workers also have a parent in their history, now outside the snapshot.
export function officeFamilyFixture(active: boolean) {
  const environment = EnvironmentId.make("local");
  const shell = (key: string, fields: Partial<OrchestrationV2ThreadShell>) =>
    presentThreadShell(environment, {
      ...makeThreadFixture({
        environmentId: environment,
        projectId: ProjectId.make("Office"),
        id: ThreadId.make(key),
        title: "Raichu 1 - Review [Studio]",
      }).source,
      ...fields,
    });
  const lead = shell("lead", { title: "Ash - Lead", office: { role: "lead" } });
  const director = shell("director", {
    title: "Pikachu",
    office: { role: "director", departmentId: "desarrollo" },
    nestedUnderThreadId: lead.id,
  });
  const other = shell("other", {
    title: "Abra",
    office: { role: "director", departmentId: "seo" },
    nestedUnderThreadId: lead.id,
  });
  const child = (parent: string) => ({
    parentThreadId: ThreadId.make(parent),
    rootThreadId: ThreadId.make("previous"),
    relationshipToParent: "subagent" as const,
  });
  const seat = {
    office: { role: "worker", departmentId: "desarrollo" },
    nestedUnderThreadId: director.id,
  } as const;
  const assigned = (id: string) =>
    shell(id, {
      ...seat,
      title: id === "peer" ? "Raichu 2 - Review [Studio]" : "Raichu 1 - Review [Studio]",
      creationSource: "mcp",
      lineage: child("previous"),
      settledOverride: "settled",
    });
  const owner = assigned("owner");
  const peer = assigned("peer");
  const native = (id: string, parent: string, running = false) =>
    shell(id, {
      ...seat,
      creationSource: "provider",
      lineage: child(parent),
      createdBy: "agent",
      latestRunId: RunId.make("run-" + id),
      activeRunId: running ? RunId.make("run-" + id) : null,
      status: running ? "running" : "completed",
      latestVisibleMessage: running
        ? null
        : {
            id: MessageId.make("result-" + id),
            role: "assistant",
            text: "Result " + id,
            updatedAt: DateTime.makeUnsafe("2026-01-02T10:00:00Z"),
          },
    });
  const coordinator = native("coordinator", owner.id);
  const steps = Array.from({ length: 78 }, (_, i) =>
    native("step-" + i, coordinator.id, active && i === 1),
  );
  const assistant = native("assistant", owner.id);
  const direct = native("direct", director.id);
  const missing = native("detached", "unavailable");
  const workflow = shell("workflow-step", {
    ...seat,
    creationSource: "server",
    lineage: { ...child(coordinator.id), workflowStep: true },
    workflowRun: { environmentId: environment, runId: "run", workflow: "fixture", step: "read" },
  });
  const family = [coordinator, ...steps, assistant, workflow];
  const seats = [lead, director, other, owner, peer];
  const helpers = [...family, direct, missing];
  return {
    environment,
    seats,
    helpers,
    lead,
    director,
    other,
    owner,
    peer,
    coordinator,
    steps,
    direct,
    family,
    missing,
    workflow,
    all: [...seats, ...helpers],
  };
}
