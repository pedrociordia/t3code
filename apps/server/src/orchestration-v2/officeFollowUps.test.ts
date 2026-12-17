import { assert, describe, it } from "@effect/vitest";
import {
  DEFAULT_OFFICE_DEPARTMENTS,
  type OfficeSeat,
  OrchestrationV2ThreadShell,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";

import { memberState } from "../mcp/toolkits/office/handlers.ts";
import { officeFollowUps } from "@t3tools/shared/officeFollowUps";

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
    latestRunRequestedAt: at(92),
    latestRunStartedAt: at(91),
    latestRunCompletedAt: at(60),
    activeRunId: null,
    status: role === "worker" ? "failed" : "completed",
    pendingRuntimeRequest: null,
    latestVisibleMessage: null,
    latestUserMessageAt: at(92),
    latestUserAuthoredMessageAt: at(92),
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
  officeFollowUps(threads, DEFAULT_OFFICE_DEPARTMENTS, NOW_MS, NOW_MS - 120 * 60_000).map(
    ({ director, stopped }) => [director.id, stopped.map(({ id }) => id)],
  );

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
        }),
        member("asks-the-user", "worker", report(60)),
        member("just-stopped", "worker", { latestRunCompletedAt: at(5) }),
        member("working", "worker", { activeRunId: "run", status: "running" }),
        member("archived", "worker", { archivedAt: at(10) }),
        member("settled", "worker", { settledOverride: "settled", settledAt: at(10) }),
        member("snoozed", "worker", { snoozedUntil: at(-60) }),
        member("never-ran", "worker", { latestRunId: null, latestRunCompletedAt: null }),
      ]),
      [["director", ["stopped", "answered", "stopped-first"]]],
    );
  });

  it("does not wake a director for old, finished, settled or blocked work", () => {
    const resting = [
      { status: "completed" },
      {
        status: "completed",
        officeReport: { text: "Waiting on a third party", needsUser: [], at: at(60) },
      },
      { status: "waiting" },
      { status: "queued" },
      { status: "cancelled" },
      { status: "interrupted", latestRunStopRequested: true },
      { settledAt: at(10) },
      { blockedOnThreadWait: true },
      { hasActionableProposedPlan: true },
      { pendingGuestMessageCount: 1 },
      { latestUserMessageAt: at(5) },
    ].map((state, index) => member(String(index), "worker", state));
    assert.deepEqual(told([director, ...resting]), []);
    const failed = member("failed", "worker");
    const waiting = member("director", "director", {
      officeReport: { text: "", needsUser: ["Choose"], at: at(60) },
    });
    assert.deepEqual(told([waiting, failed]), []);
    assert.deepEqual(
      officeFollowUps([director, failed], DEFAULT_OFFICE_DEPARTMENTS, NOW_MS, NOW_MS),
      [],
    );
  });

  it("skips a pre-update turn that recovery fails later, including a late start", () => {
    const recovered = [
      { latestRunRequestedAt: at(135), latestRunStartedAt: at(130) },
      { latestRunRequestedAt: at(135), latestRunStartedAt: at(110) },
      { latestRunStartedAt: null },
      { latestRunRequestedAt: null },
      { latestRunBackgroundWake: true },
      { officeReport: { text: "Waiting on a supplier", needsUser: [], at: at(63) } },
      {
        officeReport: { text: "Approval", needsUser: ["Choose"], at: at(100) },
        latestUserAuthoredMessageAt: at(110),
      },
    ].map((state, index) => member(String(index), "worker", state));
    assert.deepEqual(told([director, ...recovered]), []);
    assert.deepEqual(told([director, ...recovered, member("fresh", "worker")]), [
      ["director", ["fresh"]],
    ]);
  });

  it("derives only one review status per effective run and never a message", () => {
    const worker = member("one", "worker");
    const plan = (time: number, workers = [worker]) =>
      officeFollowUps(
        [director, ...workers],
        DEFAULT_OFFICE_DEPARTMENTS,
        time,
        NOW_MS - 120 * 60_000,
      );
    assert.deepEqual(plan(NOW_MS - 30 * 60_000 - 1), []);
    assert.deepEqual(plan(NOW_MS), plan(NOW_MS - 30 * 60_000));
    assert.deepEqual(plan(NOW_MS + 180 * 60_000), plan(NOW_MS));
    for (const change of [
      { latestRunStopRequested: true },
      { latestRunQuiet: true },
      { lastErrorClass: "usage_limit" },
      { lastErrorClass: "permission_error" },
    ]) {
      assert.deepEqual(plan(NOW_MS, [member("one", "worker", change)]), []);
    }
  });

  it("routes an open draft after a successful turn but never competes with a live watch", () => {
    const pr = {
      host: "github.com",
      repository: "sample/demo",
      number: 5,
      url: "https://github.com/sample/demo/pull/5",
      linkedAt: at(110),
      source: "manual",
      stack: null,
      snapshot: {
        state: "open",
        title: "Draft",
        headBranch: "local",
        baseBranch: "main",
        isDraft: true,
        updatedAt: null,
        syncedAt: at(61),
      },
    };
    const watch = {
      startedAt: at(65),
      headSha: null,
      failedChecks: [],
      passed: false,
      passedChecks: [],
      remarksThrough: at(64),
      remarkIds: [],
      conflicting: false,
      wakes: 0,
    };
    const pending = {
      status: "completed",
      pullRequests: [pr],
      officeReport: { text: "Draft ready", needsUser: [], at: at(60) },
    };
    const worker = (extras: Record<string, unknown> = {}) =>
      member("draft", "worker", { ...pending, ...extras });
    assert.deepEqual(told([director, worker()]), [["director", ["draft"]]]);
    const older = { officeReport: { text: "Older", needsUser: ["Reply"], at: at(101) } };
    assert.equal(
      memberState(worker({ ...older, activeRunId: "newer", status: "running" })),
      "working",
    );
    assert.equal(
      memberState(worker({ ...older, pullRequests: [{ ...pr, watch }] })),
      "watching_pr",
    );
    assert.equal(
      memberState(worker({ officeReport: { text: "Current", needsUser: ["Choose"], at: at(60) } })),
      "waiting_for_user",
    );
    for (const extras of [
      { pullRequests: [{ ...pr, watch }] },
      { pullRequests: [{ ...pr, snapshot: { ...pr.snapshot, state: "merged" } }] },
      { goal: { objective: "test", status: "paused" } },
      { snoozedUntil: at(-10) },
      { officeReport: { text: "Decision", needsUser: ["Confirm"], at: at(60) } },
      { latestRunRequestedAt: at(200), latestRunStartedAt: at(135) },
      { activeRunId: "newer", status: "running" },
    ])
      assert.deepEqual(told([director, worker(extras)]), []);
    assert.deepEqual(
      told([
        director,
        worker({ officeReport: { text: "Older", needsUser: ["Reply"], at: at(101) } }),
      ]),
      [["director", ["draft"]]],
    );
    assert.deepEqual(
      told([director, worker({ pullRequests: [], goal: { objective: "test", status: "active" } })]),
      [["director", ["draft"]]],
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
      officeFollowUps(threads, DEFAULT_OFFICE_DEPARTMENTS, NOW_MS, NOW_MS - 120 * 60_000)[0]?.key;
    const older = member("older", "worker", { latestRunCompletedAt: at(90) });
    const newest = member("newest", "worker");
    assert.equal(keyOf([director, older, newest]), keyOf([director, newest]));
    assert.notEqual(keyOf([director, older]), keyOf([director, older, newest]));
  });
});
