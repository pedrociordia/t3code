import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import type { NativeAppIconReference } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as PlatformError from "effect/PlatformError";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import { ChildProcessSpawner } from "effect/process";

import * as ServerConfig from "../config.ts";
import * as NativeAppIconResolver from "./NativeAppIconResolver.ts";

const HOME = "/Users/me";
const APPLICATION_FOLDERS = [
  "/Applications",
  "/System/Applications",
  "/System/Library/CoreServices",
  `${HOME}/Applications`,
];

const INSTALLED_APPS = [
  { appId: "com.google.Chrome", path: "/Applications/Google Chrome.app" },
  { appId: "com.apple.Terminal", path: "/System/Applications/Utilities/Terminal.app" },
  { appId: "com.apple.finder", path: "/System/Library/CoreServices/Finder.app" },
  { appId: "com.example.mine", path: `${HOME}/Applications/Mine.app` },
  { appId: "com.example.documents", path: `${HOME}/Documents/Hidden.app` },
  {
    appId: "com.example.icloud",
    path: `${HOME}/Library/Mobile Documents/com~apple~CloudDocs/Cloud.app`,
  },
  // Shares a prefix with /Applications without being inside it.
  { appId: "com.example.sibling", path: "/Applications Old/Sibling.app" },
];

const notFound = (method: string, path: string) =>
  PlatformError.systemError({
    _tag: "NotFound",
    module: "FileSystem",
    method,
    pathOrDescriptor: path,
  });

/** Never runs Spotlight. `ignoresFolders` returns every match, whatever folders were asked for. */
const resolveIcon = (
  app: NativeAppIconReference,
  options: { readonly ignoresFolders?: boolean } = {},
) => {
  const files = new Set(
    INSTALLED_APPS.map((installed) => `${installed.path}/Contents/Resources/AppIcon.icns`),
  );
  const searches: Array<{ readonly folders: Array<string>; readonly rest: Array<string> }> = [];
  const converted: Array<string> = [];
  const spotlight = (args: ReadonlyArray<string>) => {
    const folders: Array<string> = [];
    const rest: Array<string> = [];
    for (let index = 0; index < args.length; index++) {
      if (args[index] === "-onlyin") folders.push(args[++index]!);
      else rest.push(args[index]!);
    }
    searches.push({ folders, rest });
    return INSTALLED_APPS.filter(
      (installed) =>
        (rest[0]!.includes(`'${installed.appId}'`) ||
          rest[0]!.includes(`'${installed.path.split("/").at(-1)!.replace(".app", "")}'`)) &&
        (options.ignoresFolders ||
          folders.length === 0 ||
          folders.some((folder) => installed.path.startsWith(`${folder}/`))),
    )
      .map((installed) => `${installed.path}\n`)
      .join("");
  };
  const fileSystem = FileSystem.makeNoop({
    realPath: (path) => Effect.succeed(path),
    stat: (path) =>
      files.has(path)
        ? Effect.succeed({ type: "File" } as FileSystem.File.Info)
        : Effect.fail(notFound("stat", path)),
    readDirectory: () => Effect.succeed([]),
    makeDirectory: () => Effect.void,
    rename: (from, to) =>
      Effect.sync(() => {
        files.delete(from);
        files.add(to);
      }),
    remove: (path) => Effect.fail(notFound("remove", path)),
  });
  const spawner = ChildProcessSpawner.make((command) =>
    Effect.sync(() => {
      if (command._tag !== "StandardCommand") throw new Error("Expected a standard command");
      const { command: name } = command;
      const args = command.args.map(String);
      let output = "";
      if (name === "/usr/bin/mdfind") output = spotlight(args);
      if (name === "/usr/bin/sips") {
        converted.push(args.at(-3)!);
        files.add(args.at(-1)!);
      }
      return ChildProcessSpawner.makeHandle({
        pid: ChildProcessSpawner.ProcessId(1),
        exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(0)),
        exitStatus: Effect.succeed({ _tag: "Exited", code: ChildProcessSpawner.ExitCode(0) }),
        isRunning: Effect.succeed(false),
        kill: () => Effect.void,
        unref: Effect.succeed(Effect.void),
        stdin: Sink.drain,
        stdout: Stream.make(new TextEncoder().encode(output)),
        stderr: Stream.empty,
        all: Stream.make(new TextEncoder().encode(output)),
        getInputFd: () => Sink.drain,
        getOutputFd: () => Stream.empty,
      });
    }),
  );
  return Effect.gen(function* () {
    const resolver = yield* NativeAppIconResolver.make;
    return { icon: yield* resolver.resolve(app), searches, converted };
  }).pipe(
    Effect.provideService(HostProcess.Platform, "darwin"),
    Effect.provideService(HostProcess.HomeDirectory, HOME),
    Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
    Effect.provideService(FileSystem.FileSystem, fileSystem),
    Effect.provide(
      ServerConfig.layerTest(HOME, { prefix: "t3-native-app-icon-" }).pipe(
        Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
      ),
    ),
  );
};

it.effect.each([
  { _tag: "app-id", appId: "com.google.Chrome" },
  { _tag: "display-name", displayName: "Google Chrome" },
] as const)("searches only the application folders for $_tag", (app) =>
  Effect.gen(function* () {
    const { searches } = yield* resolveIcon(app);
    expect(searches).toHaveLength(1);
    expect(searches[0]!.folders).toEqual(APPLICATION_FOLDERS);
    expect(searches[0]!.rest).toHaveLength(1);
  }),
);

it.effect.each(["com.google.Chrome", "com.apple.Terminal", "com.apple.finder", "com.example.mine"])(
  "still finds the icon of %s",
  (appId) =>
    Effect.gen(function* () {
      const { icon, converted } = yield* resolveIcon({ _tag: "app-id", appId });
      const installed = INSTALLED_APPS.find((candidate) => candidate.appId === appId)!;
      expect(converted).toEqual([`${installed.path}/Contents/Resources/AppIcon.icns`]);
      expect(icon).toMatch(/\/native-app-icons\/.+-128\.png$/u);
    }),
);

it.effect.each([
  { appId: "com.example.documents", ignoresFolders: false },
  { appId: "com.example.documents", ignoresFolders: true },
  { appId: "com.example.icloud", ignoresFolders: true },
  { appId: "com.example.sibling", ignoresFolders: true },
])(
  "has no icon for $appId outside those folders (ignoresFolders: $ignoresFolders)",
  ({ appId, ignoresFolders }) =>
    Effect.gen(function* () {
      const { icon, converted } = yield* resolveIcon({ _tag: "app-id", appId }, { ignoresFolders });
      expect(icon).toBeNull();
      expect(converted).toEqual([]);
    }),
);
