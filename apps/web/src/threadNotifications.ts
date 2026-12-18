import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import type { ClientSettings } from "@t3tools/contracts/settings";
import { msg, type Msg } from "gt-react";

import appIconUrl from "../../../assets/prod/t3-black-web-apple-touch-180.png";

type NotificationMode = ClientSettings["notificationMode"];
export const NOTIFICATION_MODE_LABELS = {
  off: msg({ context: "notification setting, no notifications or sound" })`Off`,
  notifications: msg("Notifications only"),
  sound: msg("Sound only"),
  "notifications-and-sound": msg("Notifications with sound"),
} satisfies Record<NotificationMode, string | Msg>;

export function hasNotificationSound(mode: NotificationMode) {
  return mode === "sound" || mode === "notifications-and-sound";
}

export function hasDesktopNotifications(mode: NotificationMode) {
  return mode === "notifications" || mode === "notifications-and-sound";
}

export function createDesktopNotification(title: string, options: NotificationOptions) {
  return new Notification(title, { ...options, icon: appIconUrl, silent: true });
}

const TAG_HASH_OFFSET_BASIS = 0xcbf29ce484222325n;
const TAG_HASH_PRIME = 0x100000001b3n;
const TAG_HASH_MASK = 0xffffffffffffffffn;

/** Windows drops toast notifications with the 73-character environment/thread tag. */
export function threadNotificationTag(environmentId: EnvironmentId, threadId: ThreadId): string {
  const key = `${environmentId}:${threadId}`;
  let hash = TAG_HASH_OFFSET_BASIS;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= BigInt(key.charCodeAt(index));
    hash = (hash * TAG_HASH_PRIME) & TAG_HASH_MASK;
  }
  return hash.toString(16).padStart(16, "0");
}

let originalFavicon: HTMLLinkElement | undefined;
let badgeFavicon: HTMLLinkElement | undefined;

export function setNotificationBadge(count: number) {
  const bridge = window.desktopBridge;
  let image: string | null = null;
  if (count > 0 && (!bridge || bridge.getClientPlatform() === "win32")) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const context = canvas.getContext("2d");
    if (context) {
      context.fillStyle = "#e5484d";
      context.beginPath();
      context.arc(32, 32, 28, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = "white";
      context.font = `600 ${count > 9 ? 30 : 40}px "Segoe UI", sans-serif`;
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(count > 9 ? "9+" : String(count), 32, 34);
      image = canvas.toDataURL("image/png");
    }
  }
  if (!bridge) {
    if (image) {
      if (!badgeFavicon) {
        originalFavicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]') ?? undefined;
        badgeFavicon = document.createElement("link");
        badgeFavicon.rel = "icon";
        badgeFavicon.type = "image/png";
        badgeFavicon.sizes.value = "64x64";
        originalFavicon?.remove();
        document.head.append(badgeFavicon);
      }
      badgeFavicon.href = image;
    } else if (badgeFavicon) {
      badgeFavicon.remove();
      badgeFavicon = undefined;
      if (originalFavicon) document.head.append(originalFavicon);
      originalFavicon = undefined;
    }
  }
  void bridge?.setNotificationBadge({ count, image }).catch(() => undefined);
}

type NotificationSound = "completion" | "input";
type Motif = ReadonlyArray<readonly [number | null, number]>;

// Original chiptunes in the voice of the Game Boy's wave channel: a 4-bit triangle, low and soft, so an
// office full of agents can finish work without the room ringing. Each alert has a few motifs and never
// plays the same one twice in a row. [MIDI note or a rest, seconds]
const MOTIFS: Record<NotificationSound, ReadonlyArray<Motif>> = {
  // Short rising phrases that settle: done.
  completion: [
    [
      [67, 0.07],
      [72, 0.16],
    ],
    [
      [64, 0.06],
      [67, 0.06],
      [72, 0.15],
    ],
    [
      [69, 0.07],
      [76, 0.15],
    ],
    [
      [62, 0.06],
      [66, 0.06],
      [69, 0.15],
    ],
    [
      [65, 0.06],
      [69, 0.06],
      [72, 0.14],
    ],
  ],
  // Phrases that stay open, like a question: someone needs you.
  input: [
    [
      [72, 0.07],
      [null, 0.05],
      [72, 0.11],
    ],
    [
      [74, 0.07],
      [69, 0.13],
    ],
    [
      [67, 0.06],
      [71, 0.06],
      [69, 0.13],
    ],
  ],
};
/** Peak level. A triangle carries little energy, so this sits well under a system alert. */
const CHIP_GAIN = 0.07;
const CHIP_ATTACK_SECONDS = 0.006;
const CHIP_RELEASE_SECONDS = 0.02;
/** A burst of agents finishing chimes once; a lone alert after a pause always plays. */
const QUIET_SECONDS: Record<NotificationSound, number> = { completion: 4, input: 2.5 };

function renderMotif(context: BaseAudioContext, motif: Motif): AudioBuffer {
  const rate = context.sampleRate;
  const counts = motif.map(([, seconds]) => Math.round(seconds * rate));
  const buffer = context.createBuffer(
    1,
    counts.reduce((sum, count) => sum + count, 0),
    rate,
  );
  const data = buffer.getChannelData(0);
  const attack = Math.max(1, Math.round(CHIP_ATTACK_SECONDS * rate));
  const release = Math.max(1, Math.round(CHIP_RELEASE_SECONDS * rate));
  let offset = 0;
  motif.forEach(([midi], index) => {
    const count = counts[index]!;
    if (midi !== null) {
      const period = rate / (440 * 2 ** ((midi - 69) / 12));
      for (let i = 0; i < count; i++) {
        const phase = (i % period) / period;
        const triangle = 1 - 4 * Math.abs(phase - 0.5);
        // Sixteen steps, as the wave channel stores it: the chip colour without the square's buzz.
        const stepped = Math.round(triangle * 7.5) / 7.5;
        // A soft attack, a gentle fall and a release ramp, so no note starts or stops with a click.
        const envelope =
          Math.min(1, i / attack, (count - i) / release) * Math.exp((-2.2 * i) / count);
        data[offset + i] = stepped * CHIP_GAIN * envelope;
      }
    }
    offset += count;
  });
  return buffer;
}

let audioContext: AudioContext | undefined;
const buffers = new Map<Motif, AudioBuffer>();
const lastMotif = new Map<NotificationSound, number>();
/** When each sound may play again, on the audio context's clock. */
const quietUntil = new Map<NotificationSound, number>();

function nextMotif(sound: NotificationSound): Motif {
  const motifs = MOTIFS[sound];
  const last = lastMotif.get(sound);
  let index = Math.floor(Math.random() * motifs.length);
  if (motifs.length > 1 && index === last) index = (index + 1) % motifs.length;
  lastMotif.set(sound, index);
  return motifs[index]!;
}

function motifBuffer(context: AudioContext, motif: Motif): AudioBuffer {
  let buffer = buffers.get(motif);
  if (!buffer) {
    buffer = renderMotif(context, motif);
    buffers.set(motif, buffer);
  }
  return buffer;
}

/** Called from a gesture so browsers allow later background playback. */
export function unlockNotificationAudio() {
  // Firefox's dom.webaudio.enabled=false removes AudioContext.
  if (typeof AudioContext === "undefined") return;
  audioContext ??= new AudioContext();
  void audioContext.resume().catch(() => undefined);
}

export async function playNotificationSound(sound: NotificationSound, shouldPlay: () => boolean) {
  if (!audioContext || audioContext.state !== "running") return;
  const context = audioContext;
  if (!shouldPlay()) return;
  // Input and completion alerts keep separate quiet windows, so a question is never swallowed by a finish.
  if (context.currentTime < (quietUntil.get(sound) ?? 0)) return;
  const decoded = motifBuffer(context, nextMotif(sound));
  const source = context.createBufferSource();
  source.buffer = decoded;
  source.connect(context.destination);
  source.start();
  quietUntil.set(sound, context.currentTime + Math.max(decoded.duration, QUIET_SECONDS[sound]));
}
