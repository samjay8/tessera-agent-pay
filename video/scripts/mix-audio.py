"""Mix the score under the effects. Usage: python scripts/mix-audio.py <score.mp3>
Needs: numpy, pyloudnorm, and ffmpeg on PATH. Run `NO_PULSE=1 node scripts/make-sound.mjs` first."""
import sys, wave, subprocess, numpy as np, pyloudnorm as pyln
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", sys.argv[1], "-ar", "48000", "-ac", "2", "score48.wav"], check=True)
def load(p):
    w = wave.open(p); r = w.getframerate(); ch = w.getnchannels()
    d = np.frombuffer(w.readframes(w.getnframes()), dtype='<i2').astype(float) / 32768
    return d.reshape(-1, ch), r
sc, sr = load('score48.wav'); sf, sr2 = load('public/audio/sfx.wav')
n = 60 * sr; sc = sc[:n]; n = sc.shape[0]; t = np.arange(n) / sr
sfx = np.stack([np.interp(t, np.arange(sf.shape[0]) / sr2, sf[:, c]) for c in range(2)], 1)
g = np.full(n, 10 ** (-3 / 20)) * np.clip(t / 1.5, 0, 1)
g *= 10 ** (-(3 * np.clip((t - 28.9) / 0.8, 0, 1) * (1 - np.clip((t - 33.2) / 0.8, 0, 1))) / 20)   # calm under the phone close-up
s0, s1 = 40.85, 44.8                                                                                  # refusal: true silence
g *= np.where(t < s0 - 0.12, 1, np.where(t < s0, (s0 - t) / 0.12, np.where(t < s1, 0, np.clip((t - s1) / 1.6, 0, 1))))
g *= 10 ** ((2.5 * np.clip((t - 54.6) / 1.2, 0, 1)) / 20) * np.clip((60 - t) / 2.5, 0, 1)             # lift into the logo, fade out
env = np.abs(sfx).max(1); a = np.exp(-1 / (0.003 * sr)); r = np.exp(-1 / (0.30 * sr)); e = np.zeros(n); cur = 0.0
for i in range(n):
    x = env[i]; cur = x + a * (cur - x) if x > cur else x + r * (cur - x); e[i] = cur
mix = sc * (g * (1 - 0.55 * np.clip(e / 0.12, 0, 1)))[:, None] + sfx * 0.9                           # duck under each effect
mix[(t > s0) & (t < s1)] = 0
m = pyln.Meter(sr); mix *= 10 ** ((-16 - m.integrated_loudness(mix)) / 20)
if np.abs(mix).max() > 0.89: mix *= 0.89 / np.abs(mix).max()
w = wave.open('public/audio/mix.wav', 'wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(sr)
w.writeframes((np.clip(mix, -1, 1) * 32767).astype('<i2').tobytes()); w.close()
print('LUFS', round(m.integrated_loudness(mix), 1), 'peak', round(float(np.abs(mix).max()), 2))
