#!/usr/bin/env python3
"""Record the captioned demo video (MP4) and the README highlights GIF.

    python scripts/make_demo_media.py   # writes app/media/freescore-demo.mp4 (+ poster) and docs/media/highlights.gif

The video lives in app/ so GitHub Pages serves it (app/demo.html plays it); the GIF is for the README.

How it works, with no ffmpeg needed:
1. A fresh browser profile at iPad size (1180x820) builds the demo library and plays the built-in
   Demo Tour. Captions replace the tour card, and Chrome's screencast saves timestamped frames.
2. A second page replays those frames onto a <canvas> in real time, and Chrome's MediaRecorder
   encodes the canvas as H.264 MP4.
3. Pillow builds a small looping GIF from three highlight moments.
"""
import asyncio, base64, json, os, pathlib, shutil, socket, subprocess, sys, tempfile, time
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "media"      # README GIF
SITE = ROOT / "app" / "media"      # video + poster, published with the site
W, H = 1180, 820

# (tour step, seconds on screen, caption title, caption text). Condensed from the tour's "Say" lines.
SCENES = [
    (0, 6.5, "Your library", "Folders, setlists and markings, all stored on your device and usable offline."),
    (1, 6.5, "It opens MusicXML", "Parts from MuseScore, Finale or Sibelius (here, the Minuet in G) become clean pages you can mark up."),
    (2, 10.0, "One-tap transposition", "Concert pitch to B♭ trumpet in one tap, key signature and all. E♭, F horn and octaves too."),
    (3, 7.0, "Linked versions", "The concert and B♭ parts are linked: switch between them at the same spot in the piece."),
    (4, 9.0, "Markings, made for brass", "Pencil, highlighter and brass stamps: valve fingerings, mutes, T-K tonguing, doits and falls."),
    (5, 9.0, "Practice Spots", "Box a hard passage. Start slow; after three clean reps in a row it offers the next tempo step."),
    (6, 7.5, "A tempo for every section", "The metronome follows the music: 108 for Arban No. 28, 60 for the long-note studies."),
    (7, 7.0, "Drone & tuner", "A drone in the piece's key for long tones, and a tuner that can show B♭ note names."),
    (8, 7.0, "Performance safety", "Stage Lock blocks stray taps on stage, and pedals have a double-turn guard."),
    (9, 8.0, "Nothing gets lost", "Backups include every PDF. Device sync keeps the newest edit, and any sync can be undone."),
    (10, 7.5, "Shared Hubs", "A teacher can share a folder from Google Drive, Dropbox or OneDrive; new music just appears."),
]
INTRO_S, OUTRO_S = 3.5, 4.5
GIF_SCENES = {2: (1.2, 7.5), 4: (1.0, 6.5), 5: (0.8, 6.5)}  # scene -> (start, end) seconds within the scene

async def mark_up(page):
    """Close the stamp sheet and draw a quick pencil circle around a passage."""
    await page.wait_for_timeout(3500)
    await page.locator(".sheet-wrap button:has-text('Done'), .sheet button:has-text('Done')").last.click(timeout=2000)
    await page.wait_for_timeout(700)
    import math
    # Circle bars 2-3 of Arban No. 2 (page 1). Coordinates are fractions of the printed page, measured from its
    # staff lines, and converted to screen pixels from where the page actually sits, so the circle lands on the music.
    box = await page.locator(".pageslot[data-idx='0']").first.bounding_box()
    cx, cy = box["x"] + 0.378 * box["width"], box["y"] + 0.297 * box["height"]
    rx, ry = 0.118 * box["width"], 0.046 * box["height"]
    await page.mouse.move(cx + rx, cy); await page.mouse.down()
    for k in range(1, 41):
        a = k / 40 * 2.1 * math.pi
        await page.mouse.move(cx + rx * math.cos(a), cy + ry * math.sin(a)); await page.wait_for_timeout(18)
    await page.mouse.up()

async def clean_reps(page):
    """Three clean reps in a row, then accept the suggested tempo step with +."""
    import re
    await page.wait_for_timeout(2000)
    for _ in range(3):
        await page.locator("button:has-text('Clean')").first.click(timeout=2000); await page.wait_for_timeout(1000)
    await page.wait_for_timeout(600)
    await page.locator("button:visible").filter(has_text=re.compile(r"^\+$")).first.click(timeout=2000)

ACTIONS = {4: mark_up, 5: clean_reps}

OVERLAY_JS = r"""
(() => {
  const css = document.createElement('style');
  css.textContent = `
    .tour-card { display: none !important; }
    #demo-cap { position: fixed; left: 50%; bottom: 22px; transform: translateX(-50%); z-index: 9999; max-width: 780px; width: max-content;
      background: rgba(12,12,14,.86); color: #f4f4f5; border-radius: 14px; padding: 12px 20px 13px; box-shadow: 0 8px 30px rgba(0,0,0,.45);
      font: 500 19px/1.4 -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; text-align: center; transition: opacity .35s; pointer-events: none; }
    #demo-cap b { display: block; font-size: 12px; letter-spacing: .08em; text-transform: uppercase; color: #ff8a5c; margin-bottom: 3px; }
    #demo-card { position: fixed; inset: 0; z-index: 10000; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px;
      background: radial-gradient(ellipse at 50% 40%, #26262b 0%, #121214 70%); color: #f4f4f5; transition: opacity .6s;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
    #demo-card .logo { font-size: 64px; font-weight: 300; letter-spacing: -.01em; } #demo-card .logo b { color: #ff8a5c; font-weight: 700; }
    #demo-card .tag { font-size: 22px; color: #c9c9cf; } #demo-card .url { font-size: 18px; color: #ff8a5c; margin-top: 10px; }`;
  document.head.append(css);
  window.__cap = (t, s) => {
    let el = document.getElementById('demo-cap');
    if (!el) { el = document.createElement('div'); el.id = 'demo-cap'; document.body.append(el); }
    if (!t) { el.style.opacity = 0; return; }
    el.innerHTML = ''; const b = document.createElement('b'); b.textContent = t; el.append(b, s); el.style.opacity = 1;
  };
  window.__card = (tag, url) => {
    let el = document.getElementById('demo-card');
    if (tag === null) { if (el) { el.style.opacity = 0; setTimeout(() => el.remove(), 700); } return; }
    if (!el) { el = document.createElement('div'); el.id = 'demo-card'; document.body.append(el); }
    el.innerHTML = '<div class="logo">free<b>Score</b></div>'; el.style.opacity = 1;
    const a = document.createElement('div'); a.className = 'tag'; a.textContent = tag; el.append(a);
    if (url) { const u = document.createElement('div'); u.className = 'url'; u.textContent = url; el.append(u); }
  };
})();
"""

ENCODER_HTML = """<!doctype html><meta charset=utf-8><body style="margin:0;background:#000">
<canvas id=c width=%d height=%d></canvas>
<script>
window.encode = async (index, fps, mime) => {
  const c = document.getElementById('c'), g = c.getContext('2d');
  const frames = index.frames, end = index.end;
  const load = i => fetch('frames/' + frames[i][1]).then(r => r.blob()).then(createImageBitmap);
  const cache = new Map(); const want = i => { if (i < frames.length && !cache.has(i)) cache.set(i, load(i)); };
  for (let i = 0; i < 40; i++) want(i);
  let shown = await cache.get(0); g.drawImage(shown, 0, 0, c.width, c.height);
  const rec = new MediaRecorder(c.captureStream(fps), { mimeType: mime, videoBitsPerSecond: 6e6 });
  const chunks = []; rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  const stopped = new Promise(r => rec.onstop = r);
  rec.start(1000);
  const t0 = performance.now(); let cur = 0;
  await new Promise(done => {
    const tick = async () => {
      const t = (performance.now() - t0) / 1000;
      if (t >= end) return done();
      let i = cur; while (i + 1 < frames.length && frames[i + 1][0] <= t) i++;
      if (i !== cur) { shown = await cache.get(i);
        for (let k = cur; k < i; k++) { cache.get(k)?.then(b => b.close()); cache.delete(k); } cur = i; }
      g.drawImage(shown, 0, 0, c.width, c.height); // redraw every tick: a still canvas emits no frames and the MP4 timeline collapses
      for (let k = cur; k < cur + 40; k++) want(k);
      setTimeout(tick, 1000 / fps);
    };
    tick();
  });
  rec.stop(); await stopped;
  const blob = new Blob(chunks, { type: mime });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'demo.mp4'; document.body.append(a); a.click();
  return blob.size;
};
</script>""" % (W, H)


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0)); return s.getsockname()[1]


async def record(p, url, frames_dir):
    exe = os.environ.get("CHROME_PATH")
    # --window-size matters: without it the screencast is cropped to the default window height.
    args = ["--autoplay-policy=no-user-gesture-required", f"--window-size={W},{H}"]
    b = await (p.chromium.launch(executable_path=exe, args=args) if exe else p.chromium.launch(args=args))
    ctx = await b.new_context(viewport={"width": W, "height": H}, device_scale_factor=2, color_scheme="dark")  # fresh profile
    page = await ctx.new_page()
    await page.goto(url); await page.wait_for_timeout(1500)
    await page.evaluate(OVERLAY_JS)
    await page.evaluate("""async () => {
        const D = await import('./js/demo.js'); await D.makeDemo();
        const DB = await import('./js/db.js'); await DB.setSetting('lastBackup', Date.now());
        const T = await import('./js/tour.js'); await T.startTour(0); await new Promise(r => setTimeout(r, 1500)); T.endTour();
        (await import('./js/app.js')).go({ name: 'home' });
    }""")  # build the lesson demo off camera
    await page.evaluate("__card('A free, offline sheet-music reader for iPad')")
    await page.wait_for_timeout(800)

    frames, t0, n = [], None, [0]
    cdp = await ctx.new_cdp_session(page)
    async def on_frame(ev):
        nonlocal t0
        ts = ev["metadata"]["timestamp"]; t0 = ts if t0 is None else t0
        name = f"{n[0]:05d}.jpg"; n[0] += 1
        (frames_dir / name).write_bytes(base64.b64decode(ev["data"]))
        frames.append([round(ts - t0, 3), name])
        try: await cdp.send("Page.screencastFrameAck", {"sessionId": ev["sessionId"]})
        except Exception: pass
    cdp.on("Page.screencastFrame", lambda ev: asyncio.ensure_future(on_frame(ev)))
    await cdp.send("Page.startScreencast", {"format": "jpeg", "quality": 88, "maxWidth": W, "maxHeight": H, "everyNthFrame": 1})
    wall0 = time.monotonic(); marks = []

    await page.wait_for_timeout(INTRO_S * 1000 - 600)
    await page.evaluate("import('./js/tour.js').then(T => T.startTour(0))")
    await page.wait_for_timeout(600)
    await page.evaluate("__card(null)")
    for k, (step, secs, title, text) in enumerate(SCENES):
        if k: await page.evaluate("document.querySelector('.tour-card button.primary')?.click()")
        marks.append(round(time.monotonic() - wall0, 3))
        await page.evaluate("([t, s]) => __cap(t, s)", [title, text])
        t_end = time.monotonic() + secs
        if step in ACTIONS:
            try: await ACTIONS[step](page)
            except Exception as e: print(f"scene {step} action skipped: {e}")
        await page.wait_for_timeout(max(0, t_end - time.monotonic()) * 1000)
    await page.evaluate("__cap(null)")
    await page.evaluate("import('./js/tour.js').then(T => T.endTour())")
    await page.wait_for_timeout(300)
    await page.evaluate("__card('Free · works offline · no account needed', 'ananthsraman.github.io/freescore')")
    await page.wait_for_timeout(OUTRO_S * 1000)
    end = time.monotonic() - wall0
    await cdp.send("Page.stopScreencast"); await page.wait_for_timeout(300)
    await b.close()
    # Screencast timestamps start at the first frame; align the scene marks with them (close enough at 1 frame).
    return {"frames": frames, "end": round(end, 2), "marks": marks}  # the last frame is held to the end


async def encode(p, frames_dir, index, out_mp4):
    exe = os.environ.get("CHROME_PATH")
    b = await (p.chromium.launch(executable_path=exe) if exe else p.chromium.launch())
    ctx = await b.new_context(viewport={"width": W, "height": H}, accept_downloads=True)
    page = await ctx.new_page()
    async def serve(route):
        path = route.request.url.split("media.localhost/", 1)[1]
        if path == "": return await route.fulfill(body=ENCODER_HTML, content_type="text/html")
        await route.fulfill(path=str(frames_dir / path.split("/", 1)[1]), content_type="image/jpeg")
    await page.route("http://media.localhost/**", serve)
    await page.goto("http://media.localhost/")
    index = {"frames": index["frames"], "end": index["end"]}
    async with page.expect_download(timeout=0) as dl:
        size = await page.evaluate("([i]) => encode(i, 30, 'video/mp4;codecs=avc1.640028')", [index])
    await (await dl.value).save_as(out_mp4)
    await b.close()
    return size


def make_progressive(path):
    """Chrome writes fragmented MP4. On macOS, rewrite it as a regular MP4 (index up front, no re-encode)
    with the built-in avconvert, so Safari, QuickTime and GitHub's player all show the length and can seek."""
    if not shutil.which("avconvert"): return False
    tmp = pathlib.Path(path).with_suffix(".tmp.mp4")
    subprocess.run(["avconvert", "--preset", "PresetPassthrough", "--source", str(path), "--output", str(tmp), "--replace"],
                   check=True, stdout=subprocess.DEVNULL)
    tmp.replace(path); return True


def make_poster(frames_dir, index, out, scene=2, at=6.0):
    """Poster frame for the video player: the freshly transposed B♭ part."""
    from PIL import Image
    t = index["marks"][scene] + at
    name = [f for f in index["frames"] if f[0] <= t][-1][1]
    Image.open(frames_dir / name).convert("RGB").save(out, quality=82, optimize=True)


def make_gif(frames_dir, index, out_gif, fps=8, width=720):
    from PIL import Image
    frames, marks = index["frames"], index["marks"]
    times = [f[0] for f in frames]
    pick = lambda t: frames[max(0, sum(1 for x in times if x <= t) - 1)][1]
    imgs = []
    for k, (a, z) in GIF_SCENES.items():
        t = marks[k] + a
        while t < marks[k] + z:
            im = Image.open(frames_dir / pick(t)).convert("RGB")
            imgs.append(im.resize((width, round(width * im.height / im.width)), Image.LANCZOS)); t += 1 / fps
    # one shared palette from frames across all scenes, so small accents (orange, ink colours) survive
    sample = imgs[::max(1, len(imgs) // 12)]
    sheet = Image.new("RGB", (width, sample[0].height * len(sample)))
    for k, im in enumerate(sample): sheet.paste(im, (0, k * im.height))
    pal = sheet.quantize(colors=255, method=Image.Quantize.FASTOCTREE)
    q = [im.quantize(palette=pal, dither=Image.Dither.NONE) for im in imgs]
    q[0].save(out_gif, save_all=True, append_images=q[1:], duration=int(1000 / fps), loop=0, optimize=True)
    return len(q)


async def main():
    OUT.mkdir(parents=True, exist_ok=True); SITE.mkdir(parents=True, exist_ok=True)
    work = pathlib.Path(tempfile.mkdtemp(prefix="fs-demo-")); frames_dir = work / "frames"; frames_dir.mkdir()
    port = free_port()
    server = subprocess.Popen([sys.executable, str(ROOT / "app" / "serve.py"), str(port)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    try:
        async with async_playwright() as p:
            if os.environ.get("FRAMES_FROM"):  # re-encode an earlier take kept with KEEP_FRAMES=1
                work = pathlib.Path(os.environ["FRAMES_FROM"]); frames_dir = work / "frames"
                index = json.loads((work / "index.json").read_text())
            else:
                index = await record(p, f"http://localhost:{port}/", frames_dir)
            (work / "index.json").write_text(json.dumps(index))
            print(f"recorded {len(index['frames'])} frames, {index['end']:.1f}s -> {work}")
            size = await encode(p, frames_dir, index, SITE / "freescore-demo.mp4")
            prog = make_progressive(SITE / "freescore-demo.mp4")
            print(f"wrote app/media/freescore-demo.mp4 ({size / 1e6:.1f} MB{', progressive' if prog else ', fragmented'})")
    finally:
        server.terminate()
    make_poster(frames_dir, index, SITE / "demo-poster.jpg")
    n = make_gif(frames_dir, index, OUT / "highlights.gif")
    print(f"wrote docs/media/highlights.gif ({n} frames, {(OUT / 'highlights.gif').stat().st_size / 1e6:.1f} MB)")
    if not os.environ.get("KEEP_FRAMES"): shutil.rmtree(work)


if __name__ == "__main__":
    asyncio.run(main())
