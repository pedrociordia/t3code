import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  DEFAULT_OFFICE_DEPARTMENTS,
  EnvironmentId,
  type OrchestrationV2ConversationMessage,
  ThreadId,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { officeIdentityOfThread } from "../../lib/office";
import { officeAgentKeys } from "../sidebar/officeRooms";
import { directorPanelData, memberStory } from "./directorPanel.logic";
import { officeHeadcount } from "./officePage.logic";

const environmentId = EnvironmentId.make("mac");
const at = (minute: number) => `2026-01-10T10:${String(minute).padStart(2, "0")}:00.000Z`;

const shell = (id: string, title: string, overrides: Partial<EnvironmentThreadShell> = {}) =>
  ({
    environmentId,
    id: ThreadId.make(id),
    title,
    archivedAt: null,
    nestedUnderThreadId: null,
    latestRun: null,
    runtime: null,
    latestUserMessageAt: null,
    pendingBackgroundTasks: [],
    ...overrides,
  }) as unknown as EnvironmentThreadShell;

const finished = (minute: number, text: string, needsUser: ReadonlyArray<string> = []) =>
  ({
    latestRun: { status: "completed", startedAt: at(0), completedAt: at(minute) },
    officeReport: { text, needsUser, at: at(minute) },
    settledOverride: "settled",
    nestedUnderThreadId: ThreadId.make("pikachu"),
  }) as unknown as Partial<EnvironmentThreadShell>;

const pikachu = shell("pikachu", "⚡️ Pikachu - Desarrollo");
const threads = [
  shell("ash", "ASH - Orquestador"),
  pikachu,
  shell("raichu-10", "Raichu 10 - Search [Acme]", finished(20, "Search is live.")),
  shell("raichu-2", "Raichu 2 - Backups [Acme]", finished(30, "Copied.", ["Approve the deploy"])),
  shell("raichu-3", "Raichu 3 - Login [Acme]", {
    ...finished(10, "Login works.", ["Choose a provider"]),
    latestUserMessageAt: at(15),
  }),
  shell("inner", "Explore the repository layout", {
    nestedUnderThreadId: ThreadId.make("pikachu"),
  }),
];

describe("directorPanelData", () => {
  it("gathers what the team finished and what still waits for the user", () => {
    const { members, asks, doing, done } = directorPanelData(
      pikachu,
      threads,
      DEFAULT_OFFICE_DEPARTMENTS,
    );
    const ids = (rows: ReadonlyArray<{ thread: EnvironmentThreadShell }>) =>
      rows.map(({ thread }) => thread.id);
    expect(ids(members)).toEqual(["pikachu", "raichu-2", "raichu-3", "raichu-10"]);
    // Raichu 3 asked too, but the user has written to it since.
    expect(asks.map((row) => [row.thread.id, row.asks])).toEqual([
      ["raichu-2", ["Approve the deploy"]],
    ]);
    expect(doing).toEqual([]);
    expect(officeHeadcount(members.map(({ thread }) => thread))).toEqual({
      people: 4,
      working: doing.length,
      needsYou: asks.length,
    });
    expect(ids(done)).toEqual(["raichu-2", "raichu-10", "raichu-3"]);
  });

  it("sums the trainer's office up by department, without the empty ones", () => {
    const office = [...threads, shell("charmander", "🔥 Charmander - Marketing")];
    const { asks, departments } = directorPanelData(office[0]!, office, DEFAULT_OFFICE_DEPARTMENTS);
    expect(
      departments.map(({ department, director, people, asking, done }) => [
        department.id,
        director?.thread.id,
        people,
        asking,
        done[0]?.thread.id,
      ]),
    ).toEqual([
      ["desarrollo", "pikachu", 4, 1, "raichu-2"],
      ["marketing", "charmander", 1, 0, undefined],
    ]);
    expect(asks.map((row) => row.thread.id)).toEqual(["raichu-2"]);
    expect(directorPanelData(pikachu, office, DEFAULT_OFFICE_DEPARTMENTS).departments).toEqual([]);
  });
});

describe("officeAgentKeys", () => {
  it("lists settled agents under their director, and not the steps inside a turn", () => {
    const key = (id: string) => scopedThreadKey(scopeThreadRef(environmentId, ThreadId.make(id)));
    const keys = officeAgentKeys(threads, new Set([key("pikachu")]), {
      identityOf: (thread) => officeIdentityOfThread(thread, DEFAULT_OFFICE_DEPARTMENTS),
      isAway: (thread) => thread.id === "raichu-3",
    });
    expect([...keys]).toEqual([key("raichu-10"), key("raichu-2")]);
  });
});

describe("memberStory", () => {
  const message = (
    role: "user" | "assistant",
    text: string,
    overrides: Partial<OrchestrationV2ConversationMessage> = {},
  ) =>
    ({
      role,
      text,
      streaming: false,
      creationSource: "web",
      ...overrides,
    }) as unknown as OrchestrationV2ConversationMessage;

  it("keeps the assignment a short reply steers, and the last finished report", () => {
    const brief = "Copy the customer table to the new project.";
    expect(
      memberStory([
        message("user", `Área PolarDex: desarrollo · Padre: Pikachu\n\n${brief}`),
        message("assistant", "Copied."),
        message("user", "go on"),
        message("user", "The subagent finished its background work.", { creationSource: "server" }),
        message("assistant", "Checking the", { streaming: true }),
      ]),
    ).toEqual({ assignment: brief, report: "Copied." });
  });
});
