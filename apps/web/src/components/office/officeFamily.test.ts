import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  deriveThreadSubagentsOverview,
  hasAnyThreadSubagents,
} from "@t3tools/client-runtime/state/thread-subagents";
import {
  resolveListedAncestorThreadRef,
  pendingSubagentRequestsByThread,
} from "@t3tools/client-runtime/state/threads";
import {
  RuntimeRequestId,
  DEFAULT_OFFICE_DEPARTMENTS,
  isProviderNativeSubagentThread,
} from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import { officeIdentityOfThread } from "../../lib/office";
import { officeTeamStandings } from "../sidebar/officeRooms";
import { directorPanelData } from "./directorPanel.logic";
import { officeFamilyFixture } from "./officeFamily.test-fixtures";

it.each([true, false])(
  "keeps the assigned seats and the complete family on restore (running %s)",
  (active) => {
    const {
      owner,
      peer,
      director,
      all,
      helpers,
      environment,
      seats,
      steps,
      coordinator,
      family,
      direct,
      missing,
    } = officeFamilyFixture(active);
    const identity = (t: typeof owner) => officeIdentityOfThread(t, DEFAULT_OFFICE_DEPARTMENTS);
    expect(isProviderNativeSubagentThread(coordinator.source)).toBe(true);
    expect(steps.every((t) => isProviderNativeSubagentThread(t.source))).toBe(true);
    expect(
      helpers.every(
        (t) => t.source.office?.role === "worker" && t.source.nestedUnderThreadId === director.id,
      ),
    ).toBe(true);
    for (const snapshot of [all, all.toReversed()]) {
      expect(
        snapshot
          .filter(identity)
          .map((t) => t.id)
          .sort(),
      ).toEqual(seats.map((t) => t.id).sort());
      expect(
        directorPanelData(director, snapshot, DEFAULT_OFFICE_DEPARTMENTS)
          .members.map((t) => t.thread.id)
          .sort(),
      ).toEqual([director.id, owner.id, peer.id].sort());
      const ref = (t: typeof owner) => scopeThreadRef(environment, t.id);
      const listed = (t: typeof owner) =>
        resolveListedAncestorThreadRef(ref(t), snapshot, (t) => !!identity(t));
      for (const t of family) expect(listed(t)).toEqual(ref(owner));
      for (const t of [peer, owner, missing]) expect(listed(t)).toEqual(ref(t));
      expect(listed(direct)).toEqual(ref(director));
      const input = (t: typeof owner) => ({
        currentThreadId: t.id,
        shells: snapshot.map((x) => x.source),
        projection: null,
      });
      expect(hasAnyThreadSubagents(input(owner))).toBe(true);
      const rows = deriveThreadSubagentsOverview(input(owner)).rows;
      expect(rows.map((t) => t.childThreadId).sort()).toEqual(family.map((t) => t.id).sort());
      expect(rows.filter((t) => t.depth === 1 && t.parentThreadId === coordinator.id)).toHaveLength(
        79,
      );
      expect(deriveThreadSubagentsOverview(input(peer)).rows).toHaveLength(0);
      expect(
        deriveThreadSubagentsOverview(input(director)).rows.map((t) => t.childThreadId),
      ).toEqual([direct.id]);
    }
  },
);

it("attributes activity by parent IDs, never through an inherited department link", () => {
  const { director, other, owner, coordinator, steps, environment } = officeFamilyFixture(true);
  const key = (t: typeof owner) => scopedThreadKey(scopeThreadRef(environment, t.id));
  const directors = new Set([key(director), key(other)]);
  const working = { ...steps[1]!, nestedUnderThreadId: other.id };
  expect([
    ...officeTeamStandings([director, other, owner, coordinator, working], directors),
  ]).toEqual([[key(director), "working"]]);
  expect(officeTeamStandings([director, other, owner, working], directors).size).toBe(0);
  expect(working.source.activeRunId).not.toBeNull();
});

it("keeps an unanswered input with the launcher and never answers or transfers it to a desk", () => {
  const { all, coordinator, owner, peer, director, steps } = officeFamilyFixture(false);
  const target = steps[0]!.source;
  const waiting = {
    ...target,
    office: null,
    creationSource: "mcp" as const,
    pendingRuntimeRequest: {
      id: RuntimeRequestId.make("pending"),
      kind: "user_input" as const,
      userOnly: true,
      createdAt: target.createdAt,
    },
  };
  const snapshot = all.map((t) => (t.id === waiting.id ? waiting : t.source));
  const requests = pendingSubagentRequestsByThread(snapshot);
  expect(requests.get(coordinator.id)).toBe("user_only_input");
  expect(requests.get(owner.id)).toBe("user_only_input");
  expect(requests.has(peer.id)).toBe(false);
  expect(requests.has(director.id)).toBe(false);
  expect(waiting.pendingRuntimeRequest.id).toBe("pending");
});
