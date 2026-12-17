import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ProviderAuthState,
  type ProviderInstallState,
  type ServerProvider,
} from "@t3tools/contracts";
import { useLocation } from "@tanstack/react-router";
import { startMainAppLocationTracking } from "../sidebar/mainAppLocation";
import { AppRouteModal, AppRouteModalClose } from "../AppRouteModal";
import "~/index.css";
import { userEvent } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";

import { act, render } from "../../../test/render";

vi.mock("../chat/GlobalVoiceInputIndicator", () => ({ GlobalVoiceInputIndicator: () => null }));

const setup = vi.hoisted(() => ({
  auth: null as ProviderAuthState | null,
  installation: null as ProviderInstallState | null,
  authState: vi.fn(() => "auth"),
  installState: vi.fn(() => "installation"),
  startAuth: vi.fn(),
  completeAuth: vi.fn(),
  respondAuth: vi.fn(),
  cancelAuth: vi.fn(),
  logoutAuth: vi.fn(),
  startInstall: vi.fn(),
  cancelInstall: vi.fn(),
  removeInstall: vi.fn(),
  confirm: vi.fn(),
}));

vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      providerAuthState: setup.authState as never,
      providerInstallState: setup.installState as never,
      startProviderAuth: setup.startAuth as never,
      completeProviderAuth: setup.completeAuth as never,
      respondProviderAuth: setup.respondAuth as never,
      cancelProviderAuth: setup.cancelAuth as never,
      logoutProviderAuth: setup.logoutAuth as never,
      startProviderInstall: setup.startInstall as never,
      cancelProviderInstall: setup.cancelInstall as never,
      removeProviderInstallation: setup.removeInstall as never,
    },
  };
});
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((command: unknown) => command) as never,
}));
const queryListeners = vi.hoisted(() => new Set<() => void>());
vi.mock(import("../../state/query"), async (original) => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => {
    queryListeners.add(listener);
    return () => queryListeners.delete(listener);
  };
  return {
    ...(await original()),
    useEnvironmentQuery: ((atom: string) => ({
      data: useSyncExternalStore(subscribe, () =>
        atom === "auth" ? setup.auth : setup.installation,
      ),
      error: null,
      isPending: false,
      refresh: vi.fn(),
    })) as never,
  };
});
const publish = () =>
  act(async () => {
    for (const listener of queryListeners) listener();
  });
vi.mock(import("../../localApi"), async (original) => ({
  ...(await original()),
  ensureLocalApi: () => ({ dialogs: { confirm: setup.confirm } }) as never,
}));

vi.mock(import("./providerSignInRouting"), async (original) => ({
  ...(await original()),
  readProviderAuthCallbackMode: () => "server" as const,
}));
import { ProviderAuthenticationSection } from "./ProviderAuthenticationSection";
import { ProviderSetupSection } from "./ProviderSetupSection";

const environmentId = EnvironmentId.make("remote-google");
const instanceId = ProviderInstanceId.make("antigravity_work");
const provider: ServerProvider = {
  instanceId,
  driver: ProviderDriverKind.make("antigravity"),
  installed: true,
  enabled: true,
  version: "test-version",
  status: "error",
  auth: { status: "unauthenticated" },
  checkedAt: "2026-09-02T00:00:00.000Z",
  models: [],
  skills: [],
  slashCommands: [],
  setup: { canAuthenticate: true, canInstall: true },
};

function authState(patch: Partial<ProviderAuthState> = {}): ProviderAuthState {
  return {
    instanceId,
    phase: "waiting",
    flowId: "flow-1",
    authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth?state=test-only",
    expiresAt: "2026-09-02T00:05:00.000Z",
    message: null,
    ...patch,
  };
}

interface SectionOptions {
  readOnly?: boolean;
  provider?: ServerProvider;
  enabled?: boolean;
  binaryPath?: string;
}

function section(options: SectionOptions = {}) {
  return (
    <ProviderSetupSection
      environmentId={environmentId}
      environmentLabel="Remote Google device"
      instanceId={instanceId}
      provider={options.provider ?? provider}
      binaryPath={options.binaryPath}
      enabled={options.enabled ?? true}
      readOnly={options.readOnly ?? false}
      onEnable={vi.fn()}
      displayName="Antigravity"
      managedRuntime
    />
  );
}

async function renderSetup(options: SectionOptions = {}) {
  const screen = await render(section(options));
  const { container } = screen;
  const button = (label: string) =>
    [...container.querySelectorAll("button")].find(
      (element) => element.textContent === label || element.getAttribute("aria-label") === label,
    ) ?? null;
  return Object.assign(screen, {
    button,
    async click(label: string) {
      const target = button(label);
      expect(target, `button ${label}`).not.toBeNull();
      expect(target!.disabled, `${label} disabled`).toBe(false);
      await act(async () => target!.click());
    },
    occurrences: (text: string) => (container.textContent ?? "").split(text).length - 1,
    callbackInput: () =>
      container.querySelector<HTMLInputElement>(`[id="provider-callback-${instanceId}"]`)!,
  });
}

function resetSetup() {
  vi.clearAllMocks();
  setup.auth = authState();
  setup.installation = {
    driver: ProviderDriverKind.make("antigravity"),
    operationId: null,
    phase: "idle",
    downloadedBytes: 0,
    totalBytes: null,
    version: null,
    installedVersion: null,
    canRemove: false,
    message: null,
  };
  for (const command of [
    setup.startAuth,
    setup.completeAuth,
    setup.cancelAuth,
    setup.logoutAuth,
    setup.startInstall,
    setup.cancelInstall,
    setup.removeInstall,
  ]) {
    command.mockReset().mockResolvedValue({ _tag: "Success", value: undefined });
  }
  setup.confirm.mockReset().mockResolvedValue(false);
}

describe("Antigravity setup", () => {
  it("waits for verified auth after submitting a callback to the selected environment", async () => {
    resetSetup();
    const callbackUrl = "http://127.0.0.1:5555/?state=test-only&code=test-only";
    await using screen = await renderSetup();
    await userEvent.fill(screen.callbackInput(), callbackUrl);
    await screen.click("Continue");

    expect(setup.completeAuth).toHaveBeenCalledWith({
      environmentId,
      input: { instanceId, flowId: "flow-1", callbackUrl },
    });
    expect(screen.occurrences("Signed in.")).toBe(0);
    expect(screen.callbackInput().value).toBe("");

    setup.auth = authState({ phase: "verifying", authorizationUrl: null });
    await publish();
    expect(screen.occurrences("Signed in.")).toBe(0);
    setup.auth = authState({ phase: "succeeded", authorizationUrl: null });
    await screen.rerender(
      section({
        provider: { ...provider, status: "ready", auth: { status: "authenticated" } },
      }),
    );
    expect(screen.occurrences("Signed in.")).toBe(1);
  });
});

describe("Secondary Codex sign-in", () => {
  it("opens only the selected flow in Chrome once and keeps the original chat on cancel, rejection and success", async () => {
    resetSetup();
    const secondary = ProviderInstanceId.make("codex-other");
    const shared = authState({
      instanceId: secondary,
      phase: "idle",
      authorizationUrl: null,
      flowId: null,
      methods: [
        {
          id: "codex-separate",
          name: "Choose another account",
          description: null,
          type: "agent",
        },
      ],
    });
    const page = new URL("https://auth.openai.com/oauth/authorize");
    page.search = new URLSearchParams({
      client_id: "app_EMoamEEZ73f0CkXaXp7hrann",
      code_challenge: "x".repeat(43),
      code_challenge_method: "S256",
      response_type: "code",
      state: "state_example_123456",
      redirect_uri: "http://localhost:1455/auth/callback",
    }).toString();
    setup.auth = shared;
    const open = vi.fn().mockResolvedValue(true);
    vi.stubGlobal("desktopBridge", { openExternal: open });
    let stop: (() => void) | undefined;
    function ChatWithSettings() {
      const path = useLocation({ select: (l) => l.pathname });
      return (
        <>
          <input aria-label="Same chat" defaultValue="Unsent draft" />
          {path.startsWith("/settings") ? (
            <AppRouteModal label="Providers">
              <AppRouteModalClose />
              <ProviderAuthenticationSection
                instanceId={secondary}
                environmentId={environmentId}
                environmentLabel="Local"
                readOnly={false}
                provider={{
                  ...provider,
                  instanceId: secondary,
                  driver: ProviderDriverKind.make("codex"),
                  status: "ready",
                  auth: { status: "authenticated", type: "chatgpt", email: "primary@example.test" },
                }}
              />
            </AppRouteModal>
          ) : null}
        </>
      );
    }
    try {
      const chatPath = "/test/same-chat";
      await using screen = await render(<ChatWithSettings />, { router: chatPath });
      const router = screen.router!;
      stop = startMainAppLocationTracking(router);
      const chat = screen.container.querySelector("input")!;
      await router.navigate({ href: "/settings/providers" });
      await expect.poll(() => document.querySelector("[data-app-modal]")).not.toBeNull();
      const container = document.querySelector<HTMLElement>("[data-app-modal]")!;
      const button = (name: string) =>
        Array.from(container.querySelectorAll("button")).find((b) => b.textContent === name)!;
      const waiting = (id: string) =>
        authState({
          ...shared,
          phase: "waiting",
          flowId: id,
          interaction: {
            id: "codex-separate",
            type: "browser",
            url: page.href,
            requiresConsent: false,
            acceptsCallback: false,
          },
        });
      expect(container.textContent).toContain("Chrome");
      expect(container.textContent).not.toContain("Sign out");
      expect(container.textContent).not.toContain("primary@");
      expect(open).not.toHaveBeenCalled();
      for (const [index, phase] of (["cancelled", "failed", "succeeded"] as const).entries()) {
        const flowId = "click-" + index;
        setup.startAuth.mockResolvedValueOnce({
          _tag: "Success",
          value: { ...shared, phase: "starting", flowId },
        });
        await userEvent.click(button("Sign in with another account"));
        expect(setup.startAuth).toHaveBeenLastCalledWith({
          environmentId,
          input: { instanceId: secondary, callbackMode: "server", methodId: "codex-separate" },
        });
        setup.auth = waiting("stale");
        await publish();
        expect(open).toHaveBeenCalledTimes(index);
        setup.auth = waiting(flowId);
        await publish();
        setup.auth = waiting(flowId);
        await publish();
        expect(open).toHaveBeenCalledTimes(index + 1);
        expect(open).toHaveBeenLastCalledWith(
          "polardex-codex-guest:" + page.href + "&prompt=select_account",
        );
        expect(container.textContent).not.toContain("Open browser");
        expect(container.querySelector('[aria-label="Copy sign-in link"]')).toBeNull();
        if (phase === "cancelled") {
          await userEvent.click(button("Cancel"));
          expect(setup.cancelAuth).toHaveBeenCalledWith({
            environmentId,
            input: { instanceId: secondary, flowId },
          });
        }
        setup.auth = {
          ...shared,
          phase,
          flowId,
          message:
            phase === "failed"
              ? "Choose a different ChatGPT account. No account was changed."
              : null,
        };
        await publish();
        if (phase === "failed")
          expect(container.textContent).toContain("Choose a different ChatGPT account");
        expect(setup.logoutAuth).not.toHaveBeenCalled();
        expect(screen.container.querySelector("input")).toBe(chat);
        expect(chat.value).toBe("Unsent draft");
      }
      await userEvent.keyboard("{Escape}");
      await expect.poll(() => router.state.location.pathname).toBe(chatPath);
      expect(screen.container.querySelector("input")).toBe(chat);
      expect(chat.value).toBe("Unsent draft");
    } finally {
      stop?.();
      vi.unstubAllGlobals();
    }
  });
});
