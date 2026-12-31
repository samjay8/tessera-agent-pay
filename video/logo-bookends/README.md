# Animated logo open and close

Adds the Tessera logo animation to both ends of the 60 s Remotion film and
swaps in the final sound mix. This is a second step after the Remotion render,
not a Remotion composition.

```sh
npm install                                  # the two fonts
pip install -r requirements.txt
playwright install chromium
python build.py <60s-film.mp4> <output.mp4>  # also needs ffmpeg on PATH
```

Input: the 60 s render (`tessera-agent-pay-launch-film-final.mp4`).
Output: 1920x1080, 30 fps, 1963 frames (65.43 s).

| Part | Frames | Source |
|---|---|---|
| Logo open | 103 | `logo.html`, `intro(t)` |
| Film, 0 to 55.0 s | 1651 | the 60 s render |
| Logo close | 209 | `logo.html`, `outro(t)`; replaces the film's old closing card |

- `assets/f0.png` and `assets/wall.png` are the film's frames at 0 s and 55.0 s.
  The animation joins onto them, so re-extract both if those shots change:
  `ffmpeg -ss 0 -i film.mp4 -frames:v 1 assets/f0.png` and
  `ffmpeg -ss 55 -i film.mp4 -frames:v 1 assets/wall.png`.
  If the violet or black tile moves in the wall shot, update `OF` and the
  `patch` box in `logo.html`.
- `audio/final-mix.flac` is the finished mix (score plus tile clicks). It
  replaces the film's own audio, so changing the film's timing means remixing.
- `audio/score.py` generates the score alone. It is original music synthesised
  in code with Claude, with no samples, loops or third-party recordings.
- `assets/tessera-logo.png` is the reference logo; the animation redraws it.
- Fonts: Big Shoulders Display and Funnel Sans, installed from Fontsource.
