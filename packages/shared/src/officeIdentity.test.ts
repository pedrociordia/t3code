import { describe, expect, it } from "vite-plus/test";

import {
  OFFICE_ASSIGNMENT_MAX_LENGTH,
  OFFICE_SPECIES_COUNT,
  officeAssignmentExcerpt,
  parseOfficeTitle,
} from "./officeIdentity.ts";

describe("parseOfficeTitle", () => {
  it("reads each role the orchestrator names", () => {
    expect(parseOfficeTitle("ASH - Orquestador")).toEqual({
      kind: "trainer",
      name: "Ash",
      role: "Orquestador",
    });
    expect(parseOfficeTitle("⚡️ Pikachu - Desarrollo")).toEqual({
      kind: "director",
      name: "Pikachu",
      species: 24,
      type: "electric",
      department: "Desarrollo",
    });
    expect(parseOfficeTitle("Raichu 12 - Move login - part 2 [Acme]")).toEqual({
      kind: "agent",
      name: "Raichu",
      species: 25,
      type: "electric",
      number: 12,
      task: "Move login - part 2",
      customer: "Acme",
    });
    expect(parseOfficeTitle("Golbat 1 - Reconcile March")).toMatchObject({ customer: null });
    expect(parseOfficeTitle("Mr. Mime - Events")).toMatchObject({ kind: "director", species: 121 });
    expect(OFFICE_SPECIES_COUNT).toBe(151);
  });

  it.each([
    "Fix the Pikachu banner",
    "Pikachu",
    "Pikachu - ",
    "Login - fix redirect",
    "Ash 2 - Orquestador",
    "Try Pikachu - Desarrollo",
  ])("leaves %j as an ordinary thread", (title) => {
    expect(parseOfficeTitle(title)).toBeNull();
  });
});

describe("officeAssignmentExcerpt", () => {
  it("keeps one bounded line of plain text", () => {
    expect(officeAssignmentExcerpt("## Close the **panel**\n\n- run `vp test`\n")).toBe(
      "Close the panel run vp test",
    );
    expect(officeAssignmentExcerpt("```\nonly code\n```")).toBeNull();
    const long = officeAssignmentExcerpt("word ".repeat(80));
    expect(long).toMatch(/word…$/);
    expect(long!.length).toBeLessThanOrEqual(OFFICE_ASSIGNMENT_MAX_LENGTH);
  });
});
