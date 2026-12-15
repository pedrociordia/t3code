#!/usr/bin/env node

// Android masks a 72dp safe area inside 108dp; full-bleed backgrounds and a separate mark avoid double silhouettes/cropping.

import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import sharp from "sharp";

type IconVariant = "dev" | "nightly";

const ADAPTIVE_CANVAS = 432;
const NOTIFICATION_CANVAS = 96;
const MARK_VIEW_BOX = 24;
const ADAPTIVE_MARK_FRACTION = 0.44;
const NOTIFICATION_MARK_FRACTION = 0.92;
const COMPOSER_CANVAS_PT = 1024;
const SVG_DENSITY = 300;
const MARK_SOURCE = "apps/docs/public/logo.svg";
const MOBILE_ASSETS = "apps/mobile/assets";
const NITRO_FOREGROUND =
  "apps/mobile-nitro/android/app/src/main/res/drawable-nodpi/ic_launcher_foreground.png";

export class AndroidIconRenderError extends Schema.TaggedError<AndroidIconRenderError>()(
  "AndroidIconRenderError",
  { layer: Schema.String, cause: Schema.Defect() },
) {}

const rasterize = (layer: string, svg: string, size: number) =>
  Effect.tryPromise({
    try: () =>
      sharp(Buffer.from(svg), { density: SVG_DENSITY }).resize(size, size).png().toBuffer(),
    catch: (cause) => new AndroidIconRenderError({ layer, cause }),
  });

const renderMark = Effect.fn("androidIcons.renderMark")(function* (
  repositoryRoot: string,
  size: number,
  fraction: number,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const source = yield* fs.readFileString(path.join(repositoryRoot, MARK_SOURCE));
  const paths = source.match(/<path[^>]*\/>/g) ?? [];
  const scale = (size * fraction) / MARK_VIEW_BOX;
  const offset = (size * (1 - fraction)) / 2;
  return yield* rasterize(
    "mark",
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" fill="#fff"><g transform="translate(${offset} ${offset}) scale(${scale})">${paths.join("")}</g></svg>`,
    size,
  );
});

// The case gradient of the variant's app icon, full bleed.
const renderBackground = Effect.fn("androidIcons.renderBackground")(function* (
  repositoryRoot: string,
  variant: IconVariant,
  size: number,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const icon = yield* fs.readFileString(
    path.join(repositoryRoot, "assets", variant, "app-icon.icon", "Assets", "text.svg"),
  );
  const gradient = icon.match(/<linearGradient id="body"[\s\S]*?<\/linearGradient>/)?.[0] ?? "";
  return yield* rasterize(
    `${variant}-background`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${COMPOSER_CANVAS_PT}" height="${COMPOSER_CANVAS_PT}"><defs>${gradient}</defs><rect width="100%" height="100%" fill="url(#body)"/></svg>`,
    size,
  );
});

const exportAndroidIcons = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const repositoryRoot = path.resolve(import.meta.dirname, "..");
  const mark = yield* renderMark(repositoryRoot, ADAPTIVE_CANVAS, ADAPTIVE_MARK_FRACTION);
  const outputs = [
    [`${MOBILE_ASSETS}/android-icon-foreground.png`, mark],
    [`${MOBILE_ASSETS}/android-icon-mark.png`, mark],
    [NITRO_FOREGROUND, mark],
    [
      `${MOBILE_ASSETS}/android-notification-icon.png`,
      yield* renderMark(repositoryRoot, NOTIFICATION_CANVAS, NOTIFICATION_MARK_FRACTION),
    ],
    [
      `${MOBILE_ASSETS}/android-icon-background-dev.png`,
      yield* renderBackground(repositoryRoot, "dev", ADAPTIVE_CANVAS),
    ],
    [
      `${MOBILE_ASSETS}/android-icon-background-nightly.png`,
      yield* renderBackground(repositoryRoot, "nightly", ADAPTIVE_CANVAS),
    ],
  ] as const;
  for (const [file, contents] of outputs) {
    yield* fs.writeFile(path.join(repositoryRoot, file), contents);
    yield* Console.log(`wrote ${file}`);
  }
});

if (import.meta.main) {
  exportAndroidIcons.pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain);
}
