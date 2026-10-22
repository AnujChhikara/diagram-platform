import { readStorage, writeStorage } from "./ui.ts";

const SOUND_KEY = "dg:scroll-sound-on";
const MIN_GAP_MS = 60;
const PITCH_HZ = 1700;
const PITCH_END_HZ = 1150;
const VOLUME = 0.14;
const ATTACK_S = 0.002;
const DECAY_S = 0.03;

let context: AudioContext | undefined;
let lastTick = 0;
let enabled = readStorage<boolean>(SOUND_KEY, false);

async function ready(): Promise<AudioContext> {
  context ??= new AudioContext();
  if (context.state !== "running") await context.resume();
  return context;
}

for (const type of ["pointerdown", "keydown", "touchend"] as const) {
  window.addEventListener(type, () => enabled && void ready(), { passive: true });
}

export function soundEnabled(): boolean {
  return enabled;
}

export async function setSoundEnabled(value: boolean): Promise<void> {
  enabled = value;
  writeStorage(SOUND_KEY, value);
  if (!value) return;
  await ready();
  lastTick = 0;
  tick();
}

export function tick(): void {
  if (!enabled || !context || context.state !== "running") return;
  const now = performance.now();
  if (now - lastTick < MIN_GAP_MS) return;
  lastTick = now;
  const start = context.currentTime;
  const tone = context.createOscillator();
  tone.type = "triangle";
  tone.frequency.setValueAtTime(PITCH_HZ, start);
  tone.frequency.exponentialRampToValueAtTime(PITCH_END_HZ, start + DECAY_S);
  const gain = context.createGain();
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(VOLUME, start + ATTACK_S);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + ATTACK_S + DECAY_S);
  tone.connect(gain).connect(context.destination);
  tone.start(start);
  tone.stop(start + ATTACK_S + DECAY_S + 0.01);
}
