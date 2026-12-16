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
      assert.isAtMost(new TextEncoder().encode(text).length, 3800);
      if (role === "worker") {
        assert.include(text, "Do the assigned work");
        assert.notInclude(text, "never do the work yourself");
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
