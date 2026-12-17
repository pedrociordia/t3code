import {
  DEFAULT_OFFICE_DEPARTMENTS,
  OfficeDepartmentId,
  type OfficeSeat,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  OFFICE_ASSIGNMENT_MAX_LENGTH,
  OFFICE_SPECIES_COUNT,
  officeAssignmentExcerpt,
  officeDepartmentIdFrom,
  officeDepartmentProblem,
  officeLeaveTitle,
  officeReportExcerpt,
  officeSendProblem,
  parseOfficeTitle,
  planOfficeSeat,
  resolveOfficeSeat,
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

describe("officeReportExcerpt", () => {
  it("says what the member did and what it needs from the user", () => {
    const report = [
      "**Estado:** el contrato está listo para firmar.",
      "",
      "**Lo que espera de Ana:**",
      "- **Firma:** el anexo [2](https://example.com).",
      "1. Elegir la fecha",
      "",
      "**Espera de Acme:**",
      "- Su sello",
    ].join("\n");
    expect(officeReportExcerpt(report)).toEqual({
      text: "el contrato está listo para firmar.",
      needsUser: ["Firma: el anexo 2.", "Elegir la fecha"],
    });
  });

  it("reads the asks from a label, with their own list or on its line", () => {
    const report = [
      "Two agents are done.",
      "- **Te toca a ti:** el visto bueno",
      "  - Contrato:",
      "    - la fecha",
      "    - el importe",
      "- **En marcha:** el resto",
    ].join("\n");
    expect(officeReportExcerpt(report)).toEqual({
      text: "Two agents are done.",
      needsUser: ["Contrato: la fecha", "el importe"],
    });
    expect(officeReportExcerpt("Done.\n**Waiting on you:** sign it")?.needsUser).toEqual([
      "sign it",
    ]);
    expect(
      officeReportExcerpt("Done.\n**Te toca a ti** (dos)\n| n | a |\n|---|---|\n| 1 | pay it |")
        ?.needsUser,
    ).toEqual(["pay it"]);
  });

  it.each([
    ["### Waiting on you\n- Nothing.\n\n### Done\n- Shipped it", "Shipped it"],
    ["Still reading the repo.", "Still reading the repo."],
  ])("finds nothing to ask in %j", (message, text) => {
    expect(officeReportExcerpt(message)).toEqual({ text, needsUser: [] });
  });
});

describe("office seats", () => {
  const departments = DEFAULT_OFFICE_DEPARTMENTS;
  const thread = (id: string, title: string, office?: OfficeSeat | null) => ({ id, title, office });
  const lead = thread("lead", "ASH - Orquestador");
  const director = thread("director", "🔥 Charmander - Marketing");
  const worker = thread("worker", "Charmeleon 2 - RR.SS [Acme]");

  it("lets the stored seat win over the title, and the title decide where none is stored", () => {
    expect(resolveOfficeSeat(worker, departments)).toMatchObject({
      role: "worker",
      department: { id: "marketing" },
    });
    expect(resolveOfficeSeat({ ...worker, office: null }, departments)).toBeNull();
    expect(
      resolveOfficeSeat(
        { ...worker, office: { role: "director", departmentId: "seo" } },
        departments,
      ),
    ).toMatchObject({ role: "director", department: { id: "seo" } });
  });

  it("numbers a new worker after its siblings and puts it under its director", () => {
    expect(
      planOfficeSeat({
        request: { role: "worker", departmentId: "marketing", task: "Ads", customer: "Globex" },
        departments,
        threads: [lead, director, worker],
      }),
    ).toEqual({
      problem: null,
      seat: { role: "worker", departmentId: "marketing" },
      title: "Charmeleon 3 - Ads [Globex]",
      parent: director,
      moved: true,
    });
  });

  it("moves a worker to another department with its task, client and that department's species", () => {
    const plan = (request: Parameters<typeof planOfficeSeat>[0]["request"]) =>
      planOfficeSeat({ request, departments, threads: [lead, director, worker], current: worker });
    expect(plan({ role: "worker", departmentId: "legal" })).toMatchObject({
      title: "Wartortle 1 - RR.SS [Acme]",
      parent: null,
    });
    expect(plan({ role: "worker", species: "blastoise" })).toMatchObject({
      seat: { departmentId: "marketing" },
      moved: false,
      title: "Blastoise 1 - RR.SS [Acme]",
    });
    expect(plan({ role: "worker", task: "Reels", customer: "" })).toMatchObject({
      title: "Charmeleon 2 - Reels",
    });
    expect(plan({ role: "director" })).toMatchObject({ problem: "seat_taken", holder: director });
    expect(plan({ role: "lead" })).toMatchObject({ problem: "seat_taken", holder: lead });
    expect(officeLeaveTitle(worker.title)).toBe("RR.SS");
  });

  it("keeps a seat's own skills until it moves or goes back to the shared ones", () => {
    const current = thread("worker", worker.title, {
      role: "worker",
      departmentId: OfficeDepartmentId.make("marketing"),
      skills: ["reels"],
    });
    const seat = (request: Parameters<typeof planOfficeSeat>[0]["request"]) => {
      const plan = planOfficeSeat({ request, departments, threads: [lead, director], current });
      return plan.problem === null ? plan.seat : plan.problem;
    };
    expect(seat({ role: "worker", task: "Ads" })).toEqual(current.office);
    expect(seat({ role: "worker", skills: [] })).toMatchObject({ skills: [] });
    expect(seat({ role: "worker", skills: null })).not.toHaveProperty("skills");
    expect(seat({ role: "worker", departmentId: "legal" })).not.toHaveProperty("skills");
  });

  it("keeps each department's name and Pokémon family its own", () => {
    const candidate = {
      id: officeDepartmentIdFrom("Atención al cliente", departments),
      name: "Atención al cliente",
      emoji: "🌱",
      directorSpecies: "Oddish",
      workerSpecies: "Gloom",
      skills: [],
      instructions: "",
    };
    expect(candidate.id).toBe("atencion-al-cliente");
    expect(officeDepartmentIdFrom("Legal", departments)).toBe("legal-2");
    expect(officeDepartmentProblem(candidate, departments)).toBeNull();
    expect(officeDepartmentProblem({ ...candidate, workerSpecies: "Blastoise" }, departments)).toBe(
      "species_taken",
    );
    expect(officeDepartmentProblem({ ...candidate, name: "legal" }, departments)).toBe(
      "name_taken",
    );
  });

  it("gives a worker only its own department's work, for the client its title names", () => {
    const busy = thread("busy", "Charmeleon 1 - Revisión de montaje [ESTEVANO Hoteles]");
    const send = (sender: typeof director, client?: string) =>
      officeSendProblem({ sender, target: busy, departments, client })?.kind ?? null;
    expect(send(director)).toBe("client_missing");
    expect(send(director, "bodas.center")).toBe("client_mismatch");
    expect(send(director, "Estevano")).toBeNull();
    expect(send(thread("legal", "Squirtle - Legal"), "ESTEVANO Hoteles")).toBe("other_department");
    expect(send(lead)).toBeNull();
    expect(send(thread("sibling", "Charmeleon 2 - Reels [WeSound]"))).toBeNull();
  });
});
