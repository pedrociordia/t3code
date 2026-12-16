import { assert, describe, it } from "@effect/vitest";
import {
  DEFAULT_OFFICE_DEPARTMENTS,
  type OfficeSeat,
  OrchestrationV2ThreadShell,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";

import { officeFollowUps } from "./OfficeFollowUpWorker.ts";

const NOW = DateTime.makeUnsafe("2026-06-01T12:00:00.000Z");
const NOW_MS = DateTime.toEpochMillis(NOW);
const at = (minutesAgo: number) =>
  DateTime.formatIso(DateTime.subtract(NOW, { minutes: minutesAgo }));
const [department] = DEFAULT_OFFICE_DEPARTMENTS;
const decodeShell = Schema.decodeUnknownSync(Schema.toCodecJson(OrchestrationV2ThreadShell));

const member = (
  id: string,
  role: "director" | "worker",
  overrides: Record<string, unknown> = {},
) => {
  const office: OfficeSeat = { role, departmentId: department!.id };
  return decodeShell({
    id,
    projectId: "project",
    title: id,
    createdBy: "user",
    creationSource: "web",
    providerInstanceId: "codex",
    modelSelection: { instanceId: "codex", model: "model" },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    lineage: {
      rootThreadId: id,
      parentThreadId: null,
      relationshipToParent: null,
    },
    forkedFrom: null,
    activeProviderThreadId: null,
    latestRunId: `${id}-run`,
    latestRunCompletedAt: at(60),
    activeRunId: null,
    status: "completed",
    pendingRuntimeRequest: null,
    latestVisibleMessage: null,
    latestUserMessageAt: at(90),
    hasActionableProposedPlan: false,
    itemCount: 1,
    visibleItemCount: 1,
    createdAt: at(120),
    updatedAt: at(60),
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    deletedAt: null,
    office,
    ...overrides,
  });
};

const told = (threads: ReadonlyArray<OrchestrationV2ThreadShell>) =>
  officeFollowUps(threads, DEFAULT_OFFICE_DEPARTMENTS, NOW_MS).map(({ director, stopped }) => [
    director.id,
    stopped.map(({ id }) => id),
  ]);

describe("officeFollowUps", () => {
  const director = member("director", "director");

  it("names only the workers left open with nobody to wait for", () => {
    const report = (minutesAgo: number) => ({
      officeReport: { text: "", needsUser: ["Say yes"], at: at(minutesAgo) },
    });
    assert.deepEqual(
      told([
        director,
        member("stopped", "worker"),
        member("stopped-first", "worker", { latestRunCompletedAt: at(90) }),
        member("answered", "worker", {
          ...report(100),
          latestRunCompletedAt: at(100),
        }),
        member("asks-the-user", "worker", report(60)),
        member("just-stopped", "worker", { latestRunCompletedAt: at(5) }),
        member("working", "worker", { activeRunId: "run", status: "running" }),
        member("archived", "worker", { archivedAt: at(10) }),
        member("settled", "worker", { settledOverride: "settled", settledAt: at(10) }),
        member("snoozed", "worker", { snoozedUntil: at(-60) }),
        member("never-ran", "worker", { latestRunId: null, latestRunCompletedAt: null }),
      ]),
      [["director", ["stopped", "stopped-first", "answered"]]],
    );
  });

  it("waits for a busy director and skips a department without one", () => {
    const worker = member("stopped", "worker");
    assert.deepEqual(told([worker]), []);
    assert.deepEqual(
      told([member("busy", "director", { activeRunId: "run", status: "running" }), worker]),
      [],
    );
  });

  it("keeps its key until another worker stops", () => {
    const keyOf = (threads: ReadonlyArray<OrchestrationV2ThreadShell>) =>
      officeFollowUps(threads, DEFAULT_OFFICE_DEPARTMENTS, NOW_MS)[0]?.key;
    const older = member("older", "worker", { latestRunCompletedAt: at(90) });
    const newest = member("newest", "worker");
    assert.equal(keyOf([director, older, newest]), keyOf([director, newest]));
    assert.notEqual(keyOf([director, older]), keyOf([director, older, newest]));
  });
});
