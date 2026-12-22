import { assert, it } from "@effect/vitest";
import { DEFAULT_OFFICE_DEPARTMENTS } from "@t3tools/contracts";

import { officeRuntimePolicy } from "./officeInstructions.ts";

it("keeps direct requests with the specialist in every department", () => {
  const office = { departments: DEFAULT_OFFICE_DEPARTMENTS, leadSkills: [] };
  for (const department of office.departments) {
    for (const role of ["director", "worker"] as const) {
      const policy = officeRuntimePolicy(
        {
          title: "Test seat",
          nestedUnderThreadId: null,
          office: { role, departmentId: department.id },
        },
        office,
      );
      assert.equal(policy?.role, role);
      const text = policy!.instructions;
      assert.include(text, "t3_grokbot_send");
      assert.isAtMost(new TextEncoder().encode(text).length, 3800);
      if (role === "worker") {
        assert.include(text, "Do the assigned work");
        assert.notInclude(text, "never do the work yourself");
        assert.include(text, "quoting the exact words, the time and each PR it names");
        assert.include(text, "a later pause from the user overrides it");
        assert.include(text, "information, not approval");
      } else {
        for (const word of [
          "direct user",
          "audio",
          "attachments",
          "archived",
          "permission",
          "receipt",
          "t3_thread_send_attachments",
          "pending upload",
          "evidence",
          "tests",
          "handoff",
          "status",
          "transcribe",
          "workflows",
          "who did",
          "what you checked",
          "same worker",
          "CI",
          "push",
          "memory",
        ]) {
          assert.include(text, word);
        }
      }
    }
  }
  assert.isUndefined(
    officeRuntimePolicy({ title: "Plain", office: null, nestedUnderThreadId: null }, office),
  );
});

it("keeps the seat selection separate from the shared department", () => {
  const dept = DEFAULT_OFFICE_DEPARTMENTS[0]!;
  const office = { departments: [{ ...dept, skills: ["usual"] }], leadSkills: [] };
  for (const role of ["director", "worker"] as const) {
    const read = (skills?: string[]) =>
      officeRuntimePolicy(
        {
          title: "Seat",
          nestedUnderThreadId: null,
          office: { role, departmentId: dept.id, ...(skills ? { skills } : {}) },
        },
        office,
      )!.instructions;
    assert.include(read(), "usual");
    assert.notInclude(read([]), "usual");
    assert.include(read(["demo-read"]), "demo-read");
    assert.notInclude(read(["demo-read"]), "usual");
    assert.include(read(), "usual");
  }
});
