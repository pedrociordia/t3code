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
] as const)("shows each account and counts down at %i in %s", async (width, theme) => {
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
    driver: ProviderDriverKind.make("codex"),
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
                id: "secondary",
                label: "Weekly",
                kind: "weekly",
                usedPercent: i * 25,
                resetsAt: i === 4 ? undefined : "2026-12-21T11:35:00Z",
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
  const toggle = screen.getByRole("button");
  const button = toggle.element();
  expect(button.getAttribute("aria-expanded")).toBe("false");
  expect(screen.getByRole("link").elements()).toHaveLength(0);
  const rings = [...button.querySelectorAll("svg")];
  expect(rings).toHaveLength(6);
  expect(new Set(rings.map((ring) => ring.getBoundingClientRect().top)).size).toBe(1);
  expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth);
  expect(button.textContent).toContain("100%");
  expect(button.textContent).toContain("CPI");
  expect(button.textContent).toContain("CPL");
  expect(button.textContent).not.toContain("35m");
  await toggle.click();
  const links = screen.getByRole("link").elements();
  expect(links).toHaveLength(6);
  expect(links[0]?.textContent).toContain("↻ 35m");
  expect(links[0]?.getAttribute("aria-label")).toContain("resets in 35m");
  expect(links[4]?.textContent).toContain("100%");
  expect(links[4]?.textContent).not.toContain("↻");
  expect(links[5]?.textContent).toContain("Not reported");
  const section = screen.container.querySelector("section")!;
  expect(section.scrollWidth).toBeLessThanOrEqual(section.clientWidth);
  await userEvent.tab();
  expect(document.activeElement).toBe(links[0]);
  minute = "2026-12-21T11:01";
  await screen.rerender(ui());
  expect(links[0]?.textContent).toContain("↻ 34m");
  minute = "2026-12-21T11:35";
  await screen.rerender(ui());
  expect(links[0]?.textContent).toContain("Not reported");
  await userEvent.keyboard("{Escape}");
  expect(document.activeElement).toBe(button);
  expect(button.getAttribute("aria-expanded")).toBe("false");
  await userEvent.keyboard("{Enter}");
  await userEvent.tab();
  using _timers = fakeTimers();
  const pointer = (type: string) =>
    button.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: "mouse" }));
  await act(() => {
    pointer("pointerout");
  });
  await act(() => vi.advanceTimersByTime(4_000));
  expect(button.getAttribute("aria-expanded")).toBe("true");
  await act(() => {
    (document.activeElement as HTMLElement).blur();
  });
  await act(() => vi.advanceTimersByTime(1_000));
  await act(() => {
    pointer("pointerover");
  });
  await act(() => vi.advanceTimersByTime(4_000));
  expect(button.getAttribute("aria-expanded")).toBe("true");
  await act(() => {
    pointer("pointerout");
  });
  await act(() => vi.advanceTimersByTime(3_000));
  expect(button.getAttribute("aria-expanded")).toBe("false");
});
