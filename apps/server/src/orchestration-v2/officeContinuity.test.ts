import { assert, it } from "@effect/vitest";
import { DEFAULT_OFFICE_DEPARTMENTS, ThreadId, RuntimeRequestId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { makeThread } from "../../testkit/PersistenceFixtures.ts";
import { liveThreadShell } from "../mcp/McpToolAccess.testkit.ts";
import { planSeat } from "../mcp/office.ts";
import { officeChange } from "./officeContinuity.ts";
import { officeRuntimePolicy } from "./officeInstructions.ts";

const now = DateTime.makeUnsafe(0);
const office = { departments: DEFAULT_OFFICE_DEPARTMENTS, leadSkills: [] };
const id = ThreadId.make("director");
const seat = { role: "director", departmentId: "desarrollo" } as const;
const director = makeThread(id, now, { office: seat, title: "Pikachu - Desarrollo" });
const vacant = { ...director, office: null, title: "Plain" };
const shell = {
  ...liveThreadShell(id, { activeRunId: null }),
  title: director.title,
  office: seat,
  status: "completed" as const,
};
const workers = Array.from({ length: 9 }, (_, i) => ({
  ...liveThreadShell(ThreadId.make("worker-" + i), { activeRunId: null }),
  title: "Raichu " + (i + 1) + " - Review [Demo]",
  status: "completed" as const,
  ...(i === 8 ? {} : { nestedUnderThreadId: id }),
}));
it("retains a quiet legacy team even when only the worker with no link remains", () => {
  for (const team of [workers, workers.slice(-1)]) {
    for (const action of [
      "thread.archive",
      "thread.delete",
      "thread.settle",
      "thread.snooze",
      "thread.office.set",
    ]) {
      assert.isString(
        officeChange(
          director,
          action === "thread.office.set" ? vacant : director,
          action,
          office.departments,
          [shell, ...team],
          true,
        ).problem,
      );
    }
  }
  assert.equal(
    officeChange(director, vacant, "thread.office.set", office.departments, [shell], true).thread
      ?.office,
    null,
  );
  for (const extra of [
    { snoozedUntil: now },
    { pendingGuestMessageCount: 1 },
    { hasActionableProposedPlan: true },
    {
      pendingRuntimeRequest: {
        id: RuntimeRequestId.make("decision"),
        kind: "user_input" as const,
        createdAt: now,
      },
    },
    { officeReport: { text: "Decision", needsUser: ["Continue?"], at: now } },
  ]) {
    assert.isString(
      officeChange(
        director,
        vacant,
        "thread.office.set",
        office.departments,
        [{ ...shell, ...extra }],
        true,
      ).problem,
    );
  }
  const orphan = makeThread(workers[8]!.id, now, { title: workers[8]!.title });
  assert.equal(
    officeChange({ ...orphan, archivedAt: now }, orphan, "thread.unarchive", office.departments, [
      shell,
    ]).thread?.nestedUnderThreadId,
    id,
  );
  assert.isString(
    officeChange({ ...orphan, archivedAt: now }, orphan, "thread.unarchive", office.departments, [])
      .problem,
  );
});
it.effect("refers a duplicate assignment to its holder without prompting for removal", () =>
  Effect.gen(function* () {
    const error = yield* planSeat({ office, shells: [shell], request: seat }).pipe(Effect.flip);
    assert.include(error.message, id);
    assert.include(error.message, "t3_thread_send");
    assert.notInclude(error.message, "archive");
  }),
);
it("tells the lead and each director to keep the office intact", () => {
  for (const role of [
    { role: "lead" as const },
    ...office.departments.map((department) => ({
      role: "director" as const,
      departmentId: department.id,
    })),
  ]) {
    const policy = officeRuntimePolicy({ ...director, office: role }, office)!;
    assert.include(policy.instructions, "Finishing a task");
    assert.include(policy.instructions, "original conversation");
    assert.include(policy.instructions, "quote their exact words, the time and each PR they name");
    assert.include(policy.instructions, "A yes relayed by anyone else");
    assert.include(policy.instructions, "A later pause from the user overrides it");
    assert.isAtMost(new TextEncoder().encode(policy.instructions).length, 4000);
  }
});
