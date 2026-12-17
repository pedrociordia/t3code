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

const codex = (
  id: ProviderInstanceId,
  session: number,
  weekly: number,
  patch: Partial<AccountRotationCandidate> = {},
) =>
  account(id, session, {
    driver: ProviderDriverKind.make("codex"),
    continuation: { groupKey: "codex:home:/test" },
    auth: { status: "authenticated", type: "chatgpt", email: id + "@example.test" },
    models: [{ slug: "model-test", name: "Test", capabilities: null, isCustom: false }],
    usageLimits: {
      checkedAt: "2026-12-15T11:59:00.000Z",
      windows: [
        {
          id: "primary",
          label: "5h",
          kind: "session",
          usedPercent: session,
          resetsAt: "2026-12-15T13:00:00.000Z",
        },
        {
          id: "secondary",
          label: "Week",
          kind: "weekly",
          usedPercent: weekly,
          resetsAt: "2026-12-16T12:00:00.000Z",
        },
      ],
    },
    ...patch,
  });
const choose = (from: AccountRotationCandidate, to: AccountRotationCandidate) =>
  accountRotationTarget({
    settings,
    selection: { instanceId: from.instanceId, model: "model-test" },
    candidates: [from, to],
    nowMs,
  });

it("can move between two distinct Codex accounts at 90 percent and back at a later boundary", () => {
  assert.strictEqual(choose(codex(first, 89, 89), codex(second, 1, 1)), undefined);
  assert.strictEqual(choose(codex(first, 90, 5), codex(second, 89, 89)), second);
  assert.strictEqual(choose(codex(second, 5, 90), codex(first, 0, 1)), first);
  assert.strictEqual(choose(codex(first, 91, 5), codex(second, 0, 90)), undefined);
  assert.strictEqual(choose(codex(first, 91, 5), account(second, 0)), undefined);
});
it.each([
  ["expired", { resetsAt: "2026-12-15T12:00:00.000Z" }],
  ["unparseable", { resetsAt: "bad" }],
  ["wrong model", { modelIds: ["other"] }],
  ["wrong vendor", { providerIds: ["other"] }],
  ["not measured", { usedPercent: NaN }],
] as const)("does not mistake %s limits for free capacity", (_reason, patch) => {
  const next = codex(second, 1, 1);
  const limits = next.usageLimits!;
  assert.strictEqual(
    choose(codex(first, 90, 1), {
      ...next,
      usageLimits: { ...limits, windows: limits.windows.map((w) => ({ ...w, ...patch })) },
    }),
    undefined,
  );
});
it("requires a fresh supported model and a different verified CLI account", () => {
  const from = codex(first, 90, 1);
  const to = codex(second, 1, 1);
  for (const patch of [
    { models: [] },
    { modelsRetained: true },
    { auth: from.auth },
    { auth: { status: "authenticated" as const } },
    { auth: { ...to.auth, subscriptionSharing: true } },
    { usageLimits: { ...to.usageLimits!, checkedAt: "2026-12-15T11:00:00.000Z" } },
    { usageLimits: { ...to.usageLimits!, windows: to.usageLimits!.windows.slice(1) } },
  ])
    assert.strictEqual(choose(from, { ...to, ...patch }), undefined);
});

it("never interrupts a Codex run, resends a refused action or treats a hard block as a new turn", () => {
  for (const limited of [new Set<ProviderInstanceId>(), new Set([first])]) {
    assert.strictEqual(
      accountRotationTarget({
        settings,
        selection: { instanceId: first, model: "model-test" },
        candidates: [codex(first, 90, 4), codex(second, 3, 7)],
        nowMs,
        limited,
      }),
      undefined,
    );
  }
  assert.strictEqual(choose(codex(first, 100, 1), codex(second, 2, 2)), undefined);
});

it("leaves an active Codex turn and a pending question with their original account", () => {
  for (const busy of ["running", "pending"] as const) {
    assert.strictEqual(
      accountRotationTarget({
        settings,
        selection: { instanceId: first, model: "model-test" },
        candidates: [codex(first, 90, 4), codex(second, 3, 7)],
        nowMs,
        busy,
      }),
      undefined,
    );
  }
});
