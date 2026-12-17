import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import type { ClientSettings } from "@t3tools/contracts/settings";
import { msg, type Msg } from "gt-react";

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

// Original chiptunes in the Game Boy's voice: one pulse channel, stepped volume, no samples.
// [MIDI note or a rest, seconds]
const CHIPTUNES: Record<
  NotificationSound,
  { readonly duty: number; readonly notes: ReadonlyArray<readonly [number | null, number]> }
> = {
  // A bright climb that lands an octave up: done.
  completion: {
    duty: 0.25,
    notes: [
      [72, 0.06],
      [76, 0.06],
      [79, 0.06],
      [84, 0.24],
    ],
  },
  // Two quick double knocks: someone needs you.
  input: {
    duty: 0.125,
    notes: [
      [81, 0.07],
      [null, 0.03],
      [88, 0.09],
      [null, 0.12],
      [81, 0.07],
      [null, 0.03],
      [88, 0.14],
    ],
  },
};
const CHIP_GAIN = 0.14;
const CHIP_EDGE_SECONDS = 0.002;

function renderChiptune(context: BaseAudioContext, sound: NotificationSound): AudioBuffer {
  const { duty, notes } = CHIPTUNES[sound];
  const rate = context.sampleRate;
  const counts = notes.map(([, seconds]) => Math.round(seconds * rate));
  const buffer = context.createBuffer(
    1,
    counts.reduce((sum, count) => sum + count, 0),
    rate,
  );
  const data = buffer.getChannelData(0);
  const edge = Math.max(1, Math.round(CHIP_EDGE_SECONDS * rate));
  let offset = 0;
  notes.forEach(([midi], index) => {
    const count = counts[index]!;
    if (midi !== null) {
      const period = rate / (440 * 2 ** ((midi - 69) / 12));
      for (let i = 0; i < count; i++) {
        // The hardware envelope falls in steps, not a smooth fade.
        const level = CHIP_GAIN * (1 - Math.floor((i / count) * 8) / 12);
        // A short ramp at each edge keeps the square from clicking on modern speakers.
        const ramp = Math.min(1, i / edge, (count - i) / edge);
        data[offset + i] = ((i % period) / period < duty ? 1 : -1) * level * ramp;
      }
    }
    offset += count;
  });
  return buffer;
}

let audioContext: AudioContext | undefined;
const buffers = new Map<NotificationSound, AudioBuffer>();
/** When each sound's current playback ends, on the audio context's clock. */
const playingUntil = new Map<NotificationSound, number>();

function notificationBuffer(context: AudioContext, sound: NotificationSound): AudioBuffer {
  let buffer = buffers.get(sound);
  if (!buffer) {
    buffer = renderChiptune(context, sound);
    buffers.set(sound, buffer);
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
  // Coalesce same-sound bursts to avoid clipping; input and completion alerts keep separate slots.
  if (context.currentTime < (playingUntil.get(sound) ?? 0)) return;
  const decoded = notificationBuffer(context, sound);
  const source = context.createBufferSource();
  source.buffer = decoded;
  source.connect(context.destination);
  source.start();
  playingUntil.set(sound, context.currentTime + decoded.duration);
}
