import {
  CodexSettings,
  ProviderInstanceId,
  ProviderSetupError,
  type ServerProvider,
  type ServerSettings as Settings,
} from "@t3tools/contracts";
import type { ProviderAuthController } from "@t3tools/provider-core/server/auth";
import type { ProviderInstance } from "@t3tools/provider-core/server/driver";
import { withVendorCliInstallPath } from "@t3tools/provider-core/server/instanceEnvironment";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import * as ServerConfig from "../config.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as ProviderInstanceRegistry from "./ProviderInstanceRegistry.ts";
import { makeCodexCliAuth } from "./CodexCliAuth.ts";
import { materializeCodexShadowHome } from "./Drivers/CodexHomeLayout.ts";
import { resolveCodexLaunchArgs } from "./codexLaunchArgs.ts";

const decodeSettings = Schema.decodeOption(CodexSettings);
export const pendingChoice = new WeakMap<ProviderAuthController, ProviderAuthController>();
export const mainCodexId = ProviderInstanceId.make("codex");
export const fileAuthArgs = `-c 'cli_auth_credentials_store="file"'`;

export function sharesDefaultLogin(
  instance: ProviderInstance,
  primary: ProviderInstance | undefined,
) {
  const binding = instance.auth?.credentialBinding;
  return (
    instance.instanceId !== mainCodexId &&
    instance.driverKind === "codex" &&
    primary?.instanceId === mainCodexId &&
    primary.driverKind === "codex" &&
    binding?.owner === "provider" &&
    binding.key.startsWith("codex:") &&
    primary.auth?.credentialBinding?.owner === binding.owner &&
    binding.key === primary.auth.credentialBinding.key
  );
}

function identity(snapshot: ServerProvider) {
  return snapshot.enabled &&
    snapshot.installed &&
    snapshot.auth.type === "chatgpt" &&
    snapshot.auth.status === "authenticated" &&
    !snapshot.auth.subscriptionSharing
    ? snapshot.auth.email?.trim().toLowerCase()
    : undefined;
}

// This flow never enters the shared provider's credential-change lock. Only the
// secondary is reserved. An unrelated running session on the primary must survive.
export const makeAccountChooser = Effect.gen(function* () {
  const registry = yield* ProviderInstanceRegistry.ProviderInstanceRegistry;
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const store = yield* ServerSettings.ServerSettingsService;
  const { stateDir } = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const scope = yield* Scope.Scope;
  const random = yield* SecureRandom.SecureRandom;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const environment = yield* withVendorCliInstallPath(yield* HostProcess.Environment);

  const lock = yield* Semaphore.make(1);

  return (instance: ProviderInstance, original: ProviderAuthController) =>
    lock.withPermit(
      Effect.gen(function* () {
        const saved = pendingChoice.get(original);
        if (saved) return saved;
        const { instanceId } = instance;
        const failure = (detail: string) =>
          new ProviderSetupError({ instanceId, operation: "separate", detail });
        const unavailable = () =>
          failure("Cannot verify this shared Codex login. Both accounts have been left unchanged.");
        const primary = yield* registry.getInstance(mainCodexId);
        const base = original.credentialBinding?.key.slice("codex:".length);
        if (!base || !path.isAbsolute(base) || !primary || !sharesDefaultLogin(instance, primary))
          return yield* unavailable();

        const preflight = Effect.gen(function* () {
          if (
            (yield* registry.getInstance(instanceId))?.auth !== original ||
            (yield* registry.getInstance(mainCodexId))?.auth !== primary.auth ||
            (yield* original.isChangingCredentials ?? Effect.succeed(false)) ||
            (yield* primary.auth?.isChangingCredentials ?? Effect.succeed(false))
          )
            return yield* unavailable();
          const email = identity(yield* primary.snapshot.getSnapshot);
          if (!email || identity(yield* instance.snapshot.getSnapshot) !== email)
            return yield* unavailable();
          const records = new Set([
            ...(yield* projections
              .getRecoveryThreadIds("runtime")
              .pipe(Effect.mapError(unavailable))),
            ...(yield* projections
              .getRecoveryThreadIds("queued-runs")
              .pipe(Effect.mapError(unavailable))),
          ]);
          for (const threadId of records) {
            const row = yield* projections
              .getThreadRecords(threadId, [
                "providerSessions",
                "runs",
                "nodes",
                "runtimeRequests",
                "providerThreads",
              ])
              .pipe(Effect.mapError(unavailable));
            const bound = row.runs.filter((run) => run.providerInstanceId === instanceId);
            if (
              row.providerSessions.some(
                (s) =>
                  s.providerInstanceId === instanceId &&
                  s.status !== "stopped" &&
                  s.status !== "error",
              ) ||
              bound.some(
                (run) =>
                  !["completed", "failed", "cancelled", "interrupted", "rolled_back"].includes(
                    run.status,
                  ),
              ) ||
              row.runtimeRequests.some(
                (request) =>
                  request.status === "pending" &&
                  row.nodes.some(
                    (node) =>
                      node.id === request.nodeId && bound.some((run) => run.id === node.runId),
                  ),
              ) ||
              row.providerThreads.some(
                (t) =>
                  t.providerInstanceId === instanceId &&
                  (t.pendingBackgroundTasks?.length ?? 0) > 0,
              )
            )
              return yield* failure(
                "The secondary Codex still has work or a pending question. Finish it first.",
              );
          }
          return email;
        });
        let clicked: Pick<Settings, "providerInstances" | "accountRotation"> | undefined;
        const separate = Effect.gen(function* () {
          const primaryEmail = yield* preflight;
          const before = clicked;
          if (!before) return yield* unavailable();
          const secondary = before.providerInstances[instanceId];
          const options = decodeSettings(secondary?.config ?? {});
          if (
            !secondary ||
            secondary.driver !== "codex" ||
            secondary.enabled === false ||
            Object.keys(secondary.environment ?? {}).length > 0 ||
            options._tag === "None" ||
            options.value.setupMode === "managed" ||
            options.value.shadowHomePath ||
            options.value.homePath ||
            !["", "codex"].includes(options.value.binaryPath) ||
            resolveCodexLaunchArgs(options.value.launchArgs, environment) ||
            environment.OPENAI_API_KEY ||
            environment.CODEX_API_KEY ||
            environment.CODEX_ACCESS_TOKEN
          )
            return yield* failure(
              "Only an existing, unmodified shared Codex CLI can be separated here.",
            );
          if (!(yield* fs.exists(path.join(base, "sessions")).pipe(Effect.mapError(unavailable))))
            return yield* unavailable();
          const homePath = yield* fs
            .makeTempDirectoryScoped({ directory: stateDir, prefix: "codex-signin-" })
            .pipe(Effect.mapError(unavailable));
          const commit = Effect.gen(function* () {
            if ((yield* preflight) !== primaryEmail) return yield* unavailable();
            const auth = path.join(homePath, "auth.json");
            if (
              (yield* fs.realPath(auth)) !== path.join(yield* fs.realPath(homePath), "auth.json") ||
              (yield* fs.stat(auth)).type !== "File"
            )
              return yield* unavailable();
            // Keep only the CLI's fresh file. The temporary server's session and database
            // never become the shared conversation history.
            const shadowHomePath = yield* fs.makeTempDirectory({
              directory: stateDir,
              prefix: "codex-account-",
            });
            let saved = false;
            yield* Effect.gen(function* () {
              yield* materializeCodexShadowHome({
                mode: "authOverlay",
                sharedHomePath: base,
                effectiveHomePath: shadowHomePath,
                continuationKey: "codex:home:" + base,
                preserveShared: true,
              }).pipe(
                Effect.provideService(Path.Path, path),
                Effect.provideService(FileSystem.FileSystem, fs),
              );
              yield* fs.rename(auth, path.join(shadowHomePath, "auth.json"));
              if ((yield* preflight) !== primaryEmail) return yield* unavailable();
              yield* Effect.uninterruptible(
                Effect.gen(function* () {
                  const rotation = before.accountRotation;
                  const patch =
                    rotation.enabled && rotation.thresholdPercent === 90
                      ? {
                          accountRotation: {
                            instanceIds: [
                              ...new Set([...rotation.instanceIds, mainCodexId, instanceId]),
                            ],
                          },
                        }
                      : {};
                  yield* store.updateProviderInstance(
                    {
                      operation: "upsert",
                      instanceId,
                      instance: {
                        ...secondary,
                        config: { ...options.value, shadowHomePath, launchArgs: fileAuthArgs },
                      },
                    },
                    patch,
                    before,
                  );
                  saved = true;
                }),
              );
            }).pipe(
              Effect.ensuring(
                Effect.suspend(() =>
                  saved
                    ? Effect.void
                    : fs.remove(shadowHomePath, { recursive: true }).pipe(Effect.ignore),
                ),
              ),
            );
          }).pipe(Effect.mapError(unavailable));
          return { homePath, primaryEmail, commit };
        });
        const controller = yield* makeCodexCliAuth({
          instanceId,
          credentialKey: "separate:" + instanceId,
          launch: {
            binaryPath: "codex",
            launchArgs: fileAuthArgs,
            environment: {
              PATH: environment.PATH,
              HOME: environment.HOME,
              TMPDIR: environment.TMPDIR,
              LANG: environment.LANG,
            },
          },
          separate,
          onChanged: Effect.void,
        }).pipe(
          Effect.provideService(Scope.Scope, scope),
          Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
          Effect.provideService(SecureRandom.SecureRandom, random),
        );
        const choice: ProviderAuthController = {
          ...controller,
          start: Effect.fn("CodexAccountChoice.start")(function* (
            ...args: Parameters<ProviderAuthController["start"]>
          ) {
            if (yield* controller.isChangingCredentials!)
              return yield* failure("A sign-in is already in progress.");
            const { providerInstances, accountRotation } = yield* store.getSettings.pipe(
              Effect.mapError(unavailable),
            );
            clicked = { providerInstances, accountRotation };
            return yield* controller.start(...args);
          }),
        };
        pendingChoice.set(original, choice);
        return choice;
      }),
    );
});
