// Synthesises the whole soundtrack (44.1 kHz stereo WAV). No samples, no external audio.
// Event times are shared with src/timeline.ts through src/sounds.json.
import { writeFileSync, readFileSync } from "node:fs";
const SR = 44100, DUR = 60;
const T = JSON.parse(readFileSync(new URL("../src/timeline.json", import.meta.url), "utf8"));
const impact = (a) => a + T.signerDropDur;
const ev = {
  // ceramic click: each signer landing, each signer lighting up, the tap on the phone
  clicks: [
    ...T.signerDrop.map((a, i) => ({ t: impact(a), hi: 1 + i * 0.06, pan: 0.3 + i * 0.1 })),
    ...T.autoLit.map((t, i) => ({ t, hi: 1.12 + i * 0.05, pan: 0.5 })),
    { t: T.tap[1], hi: 0.9 },
    ...T.approveLit.map((t, i) => ({ t, hi: 1.12 + i * 0.05, pan: 0.5 })),
  ],
  // heavier clunk when a tile locks into the wall, and once on the logo
  clunks: [{ t: T.autoLock[1] }, { t: T.approveLock[1] }, { t: T.logoIn + 0.3, amp: 0.8 }],
  // soft thud when a tile arrives and stops
  thuds: [{ t: T.autoArrive[1] }, { t: T.approveArrive[1] }, { t: T.attackArrive[1] }, { t: T.phoneUp[1], amp: 0.35 }],
  silence: T.silence,
};
const n = SR * DUR;
const L = new Float32Array(n), R = new Float32Array(n);
let seed = 1234567;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1; // seeded LCG
const add = (t, f, pan = 0) => { // f(tSinceStart) -> sample
  const s0 = Math.floor(t * SR);
  for (let i = 0; i < SR * 0.8 && s0 + i < n; i++) {
    const v = f(i / SR);
    L[s0 + i] += v * (1 - Math.max(0, pan)); R[s0 + i] += v * (1 + Math.min(0, pan));
  }
};
const tau = Math.PI * 2;
// ceramic click: a short tick plus two damped partials
const click = (t, hi = 1, pan = 0) => {
  let lp = 0;
  add(t, (x) => {
    const nz = rnd(); lp += 0.35 * (nz - lp);
    return (0.5 * (nz - lp) * Math.exp(-x / 0.0025) +
      0.38 * Math.sin(tau * 2850 * hi * x) * Math.exp(-x / 0.028) +
      0.22 * Math.sin(tau * 1930 * hi * x) * Math.exp(-x / 0.045)) * 0.7;
  }, pan);
};
// heavier clunk when a tile locks: falling sine, thump, a ceramic ring on top
const clunk = (t, amp = 1) => {
  let lp = 0;
  add(t, (x) => {
    const f = 52 + 90 * Math.exp(-x / 0.05);
    const nz = rnd(); lp += 0.06 * (nz - lp);
    return amp * (0.85 * Math.sin(tau * f * x) * Math.exp(-x / 0.16) + 0.5 * lp * 6 * Math.exp(-x / 0.03) +
      0.16 * Math.sin(tau * 640 * x) * Math.exp(-x / 0.05));
  });
};
const thud = (t, amp = 0.5) => clunk(t, amp * 0.6);
// low pulse, 52 Hz carrier at ~1 beat per second, silent during the refusal
if (!process.env.NO_PULSE) for (let i = 0; i < n; i++) {
  const t = i / SR;
  const beat = Math.pow(0.5 + 0.5 * Math.sin(tau * 0.9 * t - 1.2), 3);
  let g = 0.2 * beat * (0.6 + 0.4 * Math.min(1, t / 6));
  g *= Math.min(1, t / 1.5) * Math.min(1, (DUR - t) / 2.5);
  const v = g * Math.sin(tau * 52 * t) + 0.05 * g * Math.sin(tau * 104 * t);
  L[i] += v; R[i] += v;
}
for (const e of ev.clicks) click(e.t, e.hi ?? 1, e.pan ?? 0);
for (const e of ev.clunks) clunk(e.t, e.amp ?? 1);
for (const e of ev.thuds) thud(e.t, e.amp ?? 0.5);
// total silence on the refusal: gate everything (including the pulse) to zero
const [s0, s1] = ev.silence;
for (let i = 0; i < n; i++) {
  const t = i / SR;
  const g = t < s0 - 0.04 || t > s1 + 0.25 ? 1 : t < s0 ? (s0 - t) / 0.04 : t > s1 ? (t - s1) / 0.25 : 0;
  L[i] *= g; R[i] *= g;
}
let peak = 0; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
const k = 0.8 / (peak || 1);
const buf = Buffer.alloc(44 + n * 4);
buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write("WAVEfmt ", 8); buf.writeUInt32LE(16, 16);
buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28);
buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(n * 4, 40);
for (let i = 0; i < n; i++) {
  buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(L[i] * k * 32767))), 44 + i * 4);
  buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(R[i] * k * 32767))), 46 + i * 4);
}
writeFileSync(new URL(process.env.NO_PULSE ? "../public/audio/sfx.wav" : "../public/audio/soundtrack.wav", import.meta.url), buf);
console.log(`soundtrack.wav ${DUR}s, peak ${peak.toFixed(2)} -> normalised to 0.8`);
