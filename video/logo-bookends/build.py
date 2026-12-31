"""Add the animated logo open and close to the 60 s film.

    python build.py path/to/60s-film.mp4 path/to/output.mp4
"""
import io, subprocess, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
FRAMES = HERE / "frames"
FPS, INTRO, FILM, OUTRO = 30, 103, 1651, 209   # frames: logo open, film kept (0-55.0 s), logo close
JOBS = [("intro", i) for i in range(INTRO)] + [("outro", i) for i in range(1, OUTRO + 1)]


def subframes(m, t):  # motion blur only while tiles are moving fast
    return 5 if (m == "intro" and (t < 1.45 or t > 2.3)) or (m == "outro" and t < 2.7) else 1


def render(jobs):
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--allow-file-access-from-files"])
        pg = b.new_page(viewport={"width": 1920, "height": 1080})
        pg.goto((HERE / "logo.html").as_uri())
        pg.evaluate("Promise.all([...['900 20px BS','800 20px BS','600 20px FS','400 20px FS'].map(f=>document.fonts.load(f)),...[...document.images].map(i=>i.decode())]).then(()=>1)")
        for m, i in jobs:
            t, a = i / FPS, 0
            n = subframes(m, t)
            for k in range(n):
                pg.evaluate("([m,t])=>draw(m,t)", [m, t + (k - (n - 1)) / n * .5 / FPS if n > 1 else t])
                a = a + np.asarray(Image.open(io.BytesIO(pg.screenshot())).convert("RGB"), float)
            Image.fromarray((a / n + .5).astype("u1")).save(FRAMES / f"{m}{i:04d}.png", compress_level=1)
        b.close()


def main(film, out):
    if not (HERE / "node_modules/@fontsource").exists():
        sys.exit("Fonts missing: run `npm install` in this folder first.")
    FRAMES.mkdir(exist_ok=True)
    with ProcessPoolExecutor(2) as ex:
        list(ex.map(render, [JOBS[0::2], JOBS[1::2]]))
    graph = (
        "[0:v]format=gbrp,setsar=1[a];"
        f"[1:v]trim=end_frame={FILM},setpts=PTS-STARTPTS,scale=in_color_matrix=bt601:in_range=pc:out_range=pc,format=gbrp,setsar=1[b];"
        f"[2:v]trim=end_frame={OUTRO},format=gbrp,setsar=1[c];"
        "[a][b][c]concat=n=3:v=1,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,"
        "setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv[v]")
    subprocess.run(["ffmpeg", "-v", "error", "-y",
        "-framerate", str(FPS), "-i", str(FRAMES / "intro%04d.png"), "-i", film,
        "-framerate", str(FPS), "-start_number", "1", "-i", str(FRAMES / "outro%04d.png"),
        "-i", str(HERE / "audio/final-mix.flac"), "-filter_complex", graph,
        "-map", "[v]", "-map", "3:a", "-r", str(FPS), "-c:v", "libx264", "-preset", "slow", "-crf", "15",
        "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", out], check=True)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(*sys.argv[1:])
