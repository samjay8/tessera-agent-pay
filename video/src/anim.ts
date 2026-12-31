// Everything is a pure function of the frame number: no CSS animation, no randomness.
export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Tiles have weight: they accelerate, stop dead, then settle a hair. */
export function drop(frame: number, startSec: number, durSec: number, from: number, to: number, fps = 30, power = 1.7, settle = 0.035) {
  const t = (frame / fps - startSec) / durSec;
  if (t <= 0) return from;
  if (t < 1) return lerp(from, to, Math.pow(t, power));
  const f = (t - 1) * durSec * fps; // frames since the stop
  const wobble = Math.exp(-f / 3.2) * Math.sin(f * 1.7) * settle * Math.abs(to - from);
  return to - wobble;
}
/** Linear progress 0..1 between two times in seconds. */
export const prog = (frame: number, aSec: number, bSec: number, fps = 30) => clamp01((frame / fps - aSec) / (bSec - aSec));
/** Hard cut (step). */
export const step = (frame: number, atSec: number, fps = 30) => (frame / fps >= atSec ? 1 : 0);
