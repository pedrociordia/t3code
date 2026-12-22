import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import { expect, it, onTestFinished, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { applyThemePalette, POKEDEX_THEME } from "~/themePalette";
import { act, fakeTimers, render } from "../../../test/render";
import { AccountUsageList } from "./SidebarAccountUsage";

it.each([
  [390, "light"],
  [390, "dark"],
  [1280, "light"],
  [1280, "dark"],
] as const)("opens each account on its own at %i in %s", async (width, theme) => {
  applyThemePalette(POKEDEX_THEME.id, theme);
  onTestFinished(() => applyThemePalette(POKEDEX_THEME.id, "light"));
  await page.viewport(width, 844);
  let minute = "2026-12-21T11:00";
  const checkedAt = "2026-12-21T11:00:00Z";
  const providers: ServerProvider[] = [
    "Codex Pine",
    "Codex Plum",
    "Codex Sun",
    "Pine",
    "Plum",
    "Sun",
  ].map((displayName, i) => ({
    displayName,
    instanceId: ProviderInstanceId.make("account" + i),
    checkedAt,
    version: null,
    models: [],
    skills: [],
    slashCommands: [],
    driver: ProviderDriverKind.make(i < 3 ? "codex" : "claudeAgent"),
    enabled: true,
    installed: true,
    status: "ready",
    auth: { status: "authenticated", email: "shared@example.test" },
    usageLimits: {
      checkedAt,
      windows:
        i === 5
          ? []
          : [
              {
                id: i < 3 ? "secondary" : "seven_day",
                label: "Weekly",
                kind: "weekly",
                usedPercent: i * 25,
                resetsAt: i === 1 ? undefined : "2026-12-21T11:35:00Z",
              },
            ],
    },
  }));
  const presentations = new Map([
    [
      EnvironmentId.make("local"),
      {
        entry: { target: { label: "Local" } },
        connection: { phase: "connected" },
        serverConfig: { providers },
      },
    ],
  ]);
  const ui = () => (
    <div className="w-56 bg-background text-foreground">
      <AccountUsageList
        presentations={presentations}
        now={Date.parse(`${minute}:00Z`)}
        showUsed
        onOpenUsage={() => {}}
      />
    </div>
  );
  await using screen = await render(ui());
  const section = screen.container.querySelector("section")!;
  const buttons = [...section.querySelectorAll("button")];
  const link = () => section.querySelector("a");
  const settled = () =>
    Promise.all(section.getAnimations({ subtree: true }).map((animation) => animation.finished));
  expect(buttons).toHaveLength(6);
  expect(link()).toBeNull();
  expect(new Set(buttons.map((button) => button.getBoundingClientRect().top)).size).toBe(1);
  expect(section.scrollWidth).toBeLessThanOrEqual(section.clientWidth);
  expect(section.textContent).toContain("CPI");
  expect(section.textContent).toContain("CPL");
  expect(section.textContent).not.toContain("35m");
  // Every account shows whose it is, and says so once when its name does not.
  expect(section.querySelectorAll("svg")).toHaveLength(12);
  expect(buttons[0]?.getAttribute("aria-label")).toBe("Codex Pine: 0% used");
  expect(buttons[3]?.getAttribute("aria-label")).toBe("Claude · Pine: 75% used");

  const pine = buttons[3]!;
  const start = section.getBoundingClientRect();
  const height = start.height;
  await userEvent.click(pine);
  await settled();
  expect(pine.getAttribute("aria-expanded")).toBe("true");
  expect(pine.getBoundingClientRect().left).toBeCloseTo(start.left, 0);
  expect(section.getBoundingClientRect().height).toBeCloseTo(height, 0);
  expect(section.scrollWidth).toBeLessThanOrEqual(section.clientWidth);
  expect(buttons.filter((button) => !button.inert)).toEqual([pine]);
  expect(link()?.textContent).toContain("Claude · Pine");
  expect(link()?.textContent).toContain("75% used");
  expect(link()?.textContent).toContain("↻ 35m");
  await userEvent.tab();
  expect(document.activeElement).toBe(link());
  minute = "2026-12-21T11:01";
  await screen.rerender(ui());
  expect(link()?.textContent).toContain("↻ 34m");
  minute = "2026-12-21T11:35";
  await screen.rerender(ui());
  expect(link()?.textContent).toContain("No limits reported.");
  await userEvent.keyboard("{Escape}");
  expect(document.activeElement).toBe(pine);
  expect(pine.getAttribute("aria-expanded")).toBe("false");
  await settled();
  expect(buttons.some((button) => button.inert)).toBe(false);

  await userEvent.click(buttons[5]!);
  await settled();
  expect(link()?.textContent).toContain("Claude · Sun");
  expect(link()?.textContent).toContain("No limits reported.");
  await userEvent.click(buttons[5]!);
  expect(buttons[5]?.getAttribute("aria-expanded")).toBe("false");

  using _timers = fakeTimers();
  const pointer = (type: string) =>
    section.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: "mouse" }));
  const isOpen = () => pine.getAttribute("aria-expanded") === "true";
  await act(() => {
    (document.activeElement as HTMLElement).blur();
    pointer("pointerover");
    pine.click();
  });
  await act(() => vi.advanceTimersByTime(4_000));
  expect(isOpen()).toBe(true);
  await act(() => {
    pointer("pointerout");
  });
  await act(() => vi.advanceTimersByTime(3_000));
  expect(isOpen()).toBe(false);
});
