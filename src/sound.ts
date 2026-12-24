import { store } from "./store";

// Bright synthesised plinks. Nothing plays until the player has tapped once.
let ac: AudioContext | null = null;
let muted = store.get("muted", false);

export function unlockAudio() {
  if (ac) { if (ac.state === "suspended") void ac.resume(); return; }
  try {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ac = new Ctor();
  } catch { ac = null; }
}
export const isMuted = () => muted;
export function setMuted(m: boolean) { muted = m; store.set("muted", m); }

function tone(freq: number, dur: number, type: OscillatorType = "sine", vol = 0.1, delay = 0, slide?: number) {
  if (!ac || muted) return;
  const t = ac.currentTime + Math.max(0, delay);
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ac.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

// Major pentatonic, climbing as a chain grows.
const SCALE = [392, 440, 523.25, 587.33, 659.25];
const note = (k: number) => SCALE[k % 5] * Math.pow(2, Math.floor(k / 5));

export const sfx = {
  water() { tone(900, 0.12, "sine", 0.08, 0, 500); },
  grow(k: number) { tone(note(k + 5), 0.09, "triangle", 0.05); },
  burst(k: number) { tone(note(Math.min(k, 14)), 0.28, "sine", 0.1); tone(note(Math.min(k, 14)) * 2, 0.12, "triangle", 0.03); },
  clear() { [0, 2, 4, 5, 7, 9, 10].forEach((k, i) => tone(note(k + 3), 0.4, "sine", 0.08, i * 0.08)); },
  fail() { tone(330, 0.3, "triangle", 0.08, 0, 220); tone(262, 0.4, "triangle", 0.07, 0.25, 180); },
  bonus() { tone(1046, 0.1, "square", 0.04); tone(1568, 0.2, "square", 0.04, 0.08); },
  undo() { tone(500, 0.08, "triangle", 0.05, 0, 350); },
};
