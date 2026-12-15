import { assert, it } from "@effect/vitest";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts";

import { type AccountRotationCandidate, accountRotationTarget } from "./AccountRotation.ts";

const claude = ProviderDriverKind.make("claudeAgent");
const [first, second, third] = ["claude", "claude-hello", "claude-gmail"].map((id) =>
  ProviderInstanceId.make(id),
) as [ProviderInstanceId, ProviderInstanceId, ProviderInstanceId];
const nowMs = Date.parse("2026-12-15T12:00:00.000Z");

const account = (
  instanceId: ProviderInstanceId,
  usedPercent: number,
  overrides: Partial<AccountRotationCandidate> = {},
): AccountRotationCandidate => ({
  instanceId,
  driver: claude,
  enabled: true,
  installed: true,
  status: "ready",
  auth: { status: "authenticated" },
  continuation: { groupKey: "claude:projects:/Users/me/.claude/projects" },
  usageLimits: {
    checkedAt: "2026-12-15T11:59:00.000Z",
    windows: [
      { id: "session", kind: "session", label: "Session", usedPercent },
      { id: "weekly", kind: "weekly", label: "Weekly", usedPercent: 10 },
    ],
  },
  ...overrides,
});

const settings = {
  enabled: true,
  thresholdPercent: 90,
  instanceIds: [first, second, third],
};
const target = (
  candidates: ReadonlyArray<AccountRotationCandidate>,
  current = first,
  overrides: Partial<typeof settings> = {},
) =>
  accountRotationTarget({
    settings: { ...settings, ...overrides },
    selection: { instanceId: current, model: "claude-opus-4-5" },
    candidates,
    nowMs,
  });

it("stays below the threshold and moves to the next listed account at it", () => {
  assert.strictEqual(target([account(first, 89), account(second, 0)]), undefined);
  assert.strictEqual(target([account(first, 90), account(second, 0)]), second);
});

it("skips accounts that are over the limit, signed out, or resume other sessions, and wraps", () => {
  assert.strictEqual(
    target([
      account(first, 95),
      account(second, 92),
      account(third, 40, { auth: { status: "unauthenticated" } }),
    ]),
    undefined,
  );
  assert.strictEqual(
    target([
      account(first, 95),
      account(second, 10, { continuation: { groupKey: "claude:projects:/elsewhere" } }),
      account(third, 10),
    ]),
    third,
  );
  assert.strictEqual(target([account(first, 10), account(third, 99)], third), first);
});

it("skips accounts it cannot measure or start, and stays when the current one has no bars", () => {
  const checkedAt = "2026-12-15T11:59:00.000Z";
  const unmeasurable: ReadonlyArray<Partial<AccountRotationCandidate>> = [
    { usageLimits: undefined },
    { usageLimits: { checkedAt, windows: [] } },
    { usageLimits: { checkedAt, windows: [], needsUsageAccess: true } },
    {
      usageLimits: {
        checkedAt,
        windows: [{ id: "session", kind: "session", label: "Session", usedPercent: 0 }],
        unavailable: { reason: "probeFailed" },
      },
    },
    { auth: { status: "unknown" } },
    { status: "error" },
    { installed: false },
    { availability: "unavailable" },
  ];
  for (const overrides of unmeasurable) {
    assert.strictEqual(target([account(first, 95), account(second, 0, overrides)]), undefined);
    assert.strictEqual(
      target([account(first, 95), account(second, 0, overrides), account(third, 0)]),
      third,
    );
  }
  assert.strictEqual(
    target([account(first, 0, { status: "warning" }), account(second, 95)], second),
    first,
  );
  const staleBars = account(first, 95, {
    usageLimits: {
      checkedAt,
      windows: [{ id: "session", kind: "session", label: "Session", usedPercent: 95 }],
      unavailable: { reason: "probeFailed" },
    },
  });
  assert.strictEqual(target([staleBars, account(second, 0)]), undefined);
});

it("ignores windows that already reset or meter other models", () => {
  const stale = account(first, 10, {
    usageLimits: {
      checkedAt: "2026-12-15T07:00:00.000Z",
      windows: [
        {
          id: "session",
          kind: "session",
          label: "Session",
          usedPercent: 100,
          resetsAt: "2026-12-15T11:00:00.000Z",
        },
        {
          id: "weekly-fable",
          kind: "weekly",
          label: "Fable",
          usedPercent: 100,
          modelIds: ["claude-fable"],
        },
      ],
    },
  });
  assert.strictEqual(target([stale, account(second, 0)]), undefined);
});

it("does nothing when off or when the thread's account is not listed", () => {
  const accounts = [account(first, 100), account(second, 0)];
  assert.strictEqual(target(accounts, first, { enabled: false }), undefined);
  assert.strictEqual(target(accounts, first, { instanceIds: [second, third] }), undefined);
});
