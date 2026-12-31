# Credits

All audio is original and generated in code. No samples, loops or third-party recordings.

- Effects (clicks, lock clunks, tile thuds): `scripts/make-sound.mjs`, sine and filtered-noise oscillators with a seeded pseudo-random generator.
- Fonts: Big Shoulders Display and Funnel Sans, from Fontsource (SIL Open Font License). The Remotion step loads them through `@remotion/google-fonts`; `logo-bookends` installs them from `@fontsource`.
- 3D: three.js, @react-three/fiber, @remotion/three. Video: Remotion.
- Colours and type follow `docs/DESIGN.md`.
- Telegram captures: real screenshots of the demo bot, cropped to the message bubble (no bot token, chat ID or private messages).
- Hashes, amounts and refusal reasons: from `public/captures/` and the repo README, extracted by `scripts/extract.mjs`.

## Music

- **Score**: original music made for this film, generated entirely in code with Claude (`logo-bookends/audio/score.py`). No samples, loops or third-party recordings.
- **Effects** (`scripts/make-sound.mjs`, run with `NO_PULSE=1`): clicks, clunks and thuds, also generated in code.
- **Mix** (`scripts/mix-audio.py`): the score is ducked under each effect, drops about 3 dB during the phone close-up, is fully silent over the refusal (40.85 s to 44.8 s), lifts into the logo and fades out. Normalised to -16 LUFS.

## Logo

- `public/logo/tessera-logo.png`: the project's own logo, supplied by the project owner. It replaces the four-tile mark that was drawn from `docs/DESIGN.md`.

## Logo bookends

- `logo-bookends/` adds the animated logo open and close to the 60 s render and swaps in the final mix (`audio/final-mix.flac`, score plus tile clicks). Its fonts are installed from Fontsource.
