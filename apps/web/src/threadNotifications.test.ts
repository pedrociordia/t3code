import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const SAMPLE_RATE = 8000;

const audio = { currentTime: 0, started: 0, rendered: 0, lastBuffer: null as unknown };

class FakeAudioContext {
  state = "running";
  destination = {};
  sampleRate = SAMPLE_RATE;
  get currentTime() {
    return audio.currentTime;
  }
  resume() {
    return Promise.resolve();
  }
  createBuffer(_channels: number, length: number, sampleRate: number) {
    audio.rendered += 1;
    const data = new Float32Array(length);
    return { duration: length / sampleRate, getChannelData: () => data };
  }
  createBufferSource() {
    const source = {
      buffer: null as unknown,
      connect() {},
      start() {
        audio.started += 1;
        audio.lastBuffer = source.buffer;
      },
    };
    return source;
  }
}

async function loadUnlocked() {
  const notifications = await import("./threadNotifications");
  notifications.unlockNotificationAudio();
  return notifications;
}

beforeEach(() => {
  vi.resetModules();
  audio.currentTime = 0;
  audio.started = 0;
  audio.rendered = 0;
  audio.lastBuffer = null;
  vi.stubGlobal("AudioContext", FakeAudioContext);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("playNotificationSound", () => {
  it("keeps a quiet window per sound, so a burst of finishes chimes once", async () => {
    const { playNotificationSound } = await loadUnlocked();
    await playNotificationSound("completion", () => true);
    await playNotificationSound("completion", () => true);
    await playNotificationSound("input", () => true);
    expect(audio.started).toBe(2);
    audio.currentTime = 2;
    await playNotificationSound("completion", () => true);
    expect(audio.started).toBe(2);
    audio.currentTime = 5;
    await playNotificationSound("completion", () => true);
    expect(audio.started).toBe(3);
  });

  it("never plays the same motif twice in a row and renders each one once", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const { playNotificationSound } = await loadUnlocked();
    const played: unknown[] = [];
    for (let i = 0; i < 4; i++) {
      audio.currentTime = i * 10;
      await playNotificationSound("completion", () => true);
      played.push(audio.lastBuffer);
    }
    expect(audio.started).toBe(4);
    for (let i = 1; i < played.length; i++) expect(played[i]).not.toBe(played[i - 1]);
    expect(audio.rendered).toBe(2);
  });

  it("stays soft: no sample of any alert goes past the peak level", async () => {
    const { playNotificationSound } = await loadUnlocked();
    await playNotificationSound("input", () => true);
    const data = (audio.lastBuffer as { getChannelData: () => Float32Array }).getChannelData();
    expect(Math.max(...data.map(Math.abs))).toBeLessThanOrEqual(0.07);
    expect(Math.max(...data.map(Math.abs))).toBeGreaterThan(0.02);
  });
});
