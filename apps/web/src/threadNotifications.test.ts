import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const SAMPLE_RATE = 8000;

const audio = { currentTime: 0, started: 0, rendered: 0 };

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
    return {
      buffer: null,
      connect() {},
      start() {
        audio.started += 1;
      },
    };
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
  vi.stubGlobal("AudioContext", FakeAudioContext);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("playNotificationSound", () => {
  it("renders each chiptune once and lets a burst of one sound play it once", async () => {
    const { playNotificationSound } = await loadUnlocked();
    await playNotificationSound("completion", () => true);
    await playNotificationSound("completion", () => true);
    await playNotificationSound("input", () => true);
    expect(audio.started).toBe(2);
    audio.currentTime = 5;
    await playNotificationSound("completion", () => true);
    expect(audio.started).toBe(3);
    expect(audio.rendered).toBe(2);
  });
});
