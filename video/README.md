# Launch film

A 65-second film for Tessera Agent Pay, made in two steps. It has no voiceover, and every number in it comes from the real runs in `public/captures/`.

| Step | What it does | Output |
|---|---|---|
| 1. Remotion render | The 60 s film: tiles, signers, the phone close-up, the refusal, the wall. 3D with `@remotion/three`. Sound is mixed in (`public/audio/mix.wav`). | `out/tessera-agent-pay-launch-film-final.mp4` (60 s) |
| 2. Logo bookends | Adds the animated logo open and close, and swaps in the final sound mix. **Not** a Remotion composition. | the final 65 s film (1963 frames) |

## Step 1: render the 60 s cut

```sh
npm ci
node scripts/extract.mjs                          # reads public/captures/ into src/data.json
NO_PULSE=1 node scripts/make-sound.mjs            # effects: clicks, clunks, thuds
python scripts/mix-audio.py path/to/score.mp3     # score under the effects (needs numpy, pyloudnorm, ffmpeg)
npx remotion render src/index.ts Film out/tessera-agent-pay-launch-film-final.mp4 --gl=angle --crf=18 --codec=h264
```

`npx remotion studio` previews it. Every position is a pure function of the frame number, so renders are repeatable. Colours and fonts follow `docs/DESIGN.md`.

## Step 2: the final 65 s film

```sh
cd logo-bookends
npm install                                  # the two fonts
pip install -r requirements.txt
playwright install chromium
python build.py ../out/tessera-agent-pay-launch-film-final.mp4 ../out/tessera-agent-pay-launch-film-logo.mp4   # needs ffmpeg on PATH
```

Output: 1920x1080, 30 fps, 1963 frames (65.43 s). It keeps the first 55.0 s of the 60 s cut, adds a 103-frame logo open and a 209-frame logo close, and replaces the film's audio with `logo-bookends/audio/final-mix.flac`. Details are in `logo-bookends/README.md`. If the shots at 0 s or 55 s change, re-extract `assets/f0.png` and `assets/wall.png` as described there.

## Truth rules

- Hashes, amounts, refusal reasons and the injected text are read from `public/captures/` by `scripts/extract.mjs`, never typed by hand.
- The phone shows real Telegram screenshots of the demo bot (cropped to the message; no token or chat ID).
- It is an animation of a real run, not a screen recording. The agent in the demo is scripted.
- Stellar testnet only; the project is unaudited.

Credits and licences: `CREDITS.md`. Rendered MP4s, `node_modules` and frame folders are not committed.
