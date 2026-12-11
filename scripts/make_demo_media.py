#!/usr/bin/env python3
"""Record the captioned demo video (MP4) and the README highlights GIF.

    python scripts/make_demo_media.py   # writes app/media/standlight-demo.mp4 (+ poster) and docs/media/highlights.gif

The video lives in app/ so GitHub Pages serves it (app/demo.html plays it); the GIF is for the README.

How it works, with no ffmpeg needed:
1. A fresh browser profile at upright iPad size (820x1180, shown inside a drawn iPad frame, held the way it sits on a music stand) builds the demo library and plays the built-in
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
W, H = 820, 1180  # iPad Air held upright: one whole page at a time, as on a music stand

# (tour step, seconds on screen, caption title, caption text): one scene per tour step, in order (the recorder taps
# Next between scenes). Captions are short versions of the tour cards.
SCENES = [
    (0, 6.0, "Your library", "Real folders inside folders, like Files. Imports keep their folder structure."),
    (1, 8.5, "Page turns you can trust", "Tap or press a Bluetooth or MIDI pedal. Stage Lock blocks stray taps; a double-turn guard stops skips."),
    (2, 9.0, "Markings", "Pencil, highlighter and brass stamps: valve fingerings, mutes, T-K tonguing, doits and falls."),
    (3, 7.0, "A tempo for every section", "Bookmarks keep their own tempo: 108 for Arban No. 28, 60 for the long-note studies."),
    (4, 8.5, "Practice Spots", "A boxed passage starts slow; three clean reps in a row bring up the next tempo step."),
    (5, 9.0, "Takes", "Record the whole piece or a section. Playback turns the pages with you; star your best take."),
    (6, 8.0, "Lesson notes", "Typed or handwritten notes, linked to a piece, open beside the music."),
    (7, 6.0, "Drone & tuner", "A drone in the piece's key for long tones, and a tuner that can show B♭ note names."),
    (8, 5.5, "Practice log", "Time on each piece, progress toward your goals, and when you last played each piece."),
    (9, 6.0, "Find Music", "Search IMSLP, Mutopia, OpenScore and CPDL, and import straight into your folders."),
    (10, 7.0, "Nothing gets lost", "Backups include every PDF, with an optional password. Any sync can be undone."),
    (11, 7.5, "MusicXML transposition", "A MusicXML part goes from concert pitch to B♭ trumpet in one tap."),
    (12, 6.5, "Shared Hubs", "A teacher can share a folder from Google Drive, Dropbox or OneDrive; new music just appears."),
]
# Soundtrack: Bach, Prelude No. 1 in C major, BWV 846, performed by Kimiko Ishizaka (Open Well-Tempered Clavier), CC0.
# A real recording, not generated: https://commons.wikimedia.org/wiki/File:Kimiko_Ishizaka_-_Bach_-_Well-Tempered_Clavier,_Book_1_-_01_Prelude_No._1_in_C_major,_BWV_846.ogg
MUSIC = pathlib.Path(__file__).resolve().parent / "media" / "bwv846-ishizaka.ogg"

INTRO_S, OUTRO_S = 3.5, 4.5
GIF_SCENES = {1: (3.2, 7.6), 2: (1.0, 6.8), 4: (0.8, 6.5), 5: (1.0, 7.5)}  # scene -> (start, end) seconds within the scene; no MusicXML scene

# The recording is shown inside an upright iPad: dark rounded bezel, the 820x1180 screen inside it.
BEZEL, PAD = 40, 36  # canvas is FW x FH = 972 x 1332: keep app/demo.html's video aspect-ratio in step
FW, FH = W + 2 * (BEZEL + PAD), H + 2 * (BEZEL + PAD)
PAPER = (228, 231, 236)

async def mark_up(page):
    """Close the stamp sheet and draw a quick pencil circle around a passage."""
    await page.wait_for_timeout(3500)
    await page.locator(".sheet-wrap button:has-text('Done'), .sheet button:has-text('Done')").last.click(timeout=2000)
    await page.wait_for_timeout(700)
    import math
    # Circle bars 2-3 of Arban No. 2 (page 1). Coordinates are fractions of the printed page, measured from its
    # staff lines, and converted to screen pixels from where the page actually sits, so the circle lands on the music.
    c = await page.evaluate("import('./js/tour.js').then(T => T.VIDEO_CIRCLE)")  # shared with the tests
    box = await page.locator(f".pageslot[data-idx='{c['page']}']").first.bounding_box()
    cx, cy = box["x"] + c["cx"] * box["width"], box["y"] + c["cy"] * box["height"]
    rx, ry = c["rx"] * box["width"], c["ry"] * box["height"]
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

async def turn_pages(page):
    """Turn the page the way a Bluetooth pedal does (PageDown)."""
    await page.wait_for_timeout(3600)
    await page.keyboard.press("PageDown")  # Arban long notes -> No. 28, the next item in the setlist

async def record_take(page):
    """Takes scene: record a short take of No. 28 (Chrome's fake microphone; the video itself stays silent), turning a page meanwhile."""
    await page.wait_for_timeout(1200)
    await page.evaluate("[...document.querySelectorAll('.takes-panel button')].find(b => /Record/.test(b.innerText))?.click()")
    await page.wait_for_timeout(2200)
    await page.evaluate("import('./js/viewer.js').then(v => v.next())")
    await page.wait_for_timeout(1800)
    await page.evaluate("[...document.querySelectorAll('.takes-panel button')].find(b => /Stop/.test(b.innerText))?.click()")
    await page.wait_for_timeout(900)
    await page.evaluate("document.querySelector('.takes-panel .btn.star')?.click()")


async def write_note(page):
    """Lesson notes scene: add today's line to the lesson entry (the Practice Spots scene moved the spot to 81)."""
    await page.wait_for_timeout(2200)
    ta = page.locator(".fpanel .jr-text")
    await ta.click()
    await page.evaluate("() => { const t = document.querySelector('.fpanel .jr-text'); t.selectionStart = t.selectionEnd = t.value.length; }")
    await page.keyboard.type("\nToday: No. 28 spot at 81.", delay=55)


ACTIONS = {1: turn_pages, 2: mark_up, 4: clean_reps, 5: record_take, 6: write_note}

OVERLAY_JS = r"""
(() => {
  const css = document.createElement('style');
  css.textContent = `
    .tour-card { display: none !important; }
    #demo-cap { position: fixed; left: 50%; bottom: 22px; transform: translateX(-50%); z-index: 9999; max-width: min(700px, calc(100vw - 56px)); width: max-content;
      background: rgba(12,12,14,.86); color: #f4f4f5; border-radius: 14px; padding: 12px 20px 13px; box-shadow: 0 8px 30px rgba(0,0,0,.45);
      font: 500 19px/1.4 -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; text-align: center; transition: opacity .35s; pointer-events: none; }
    #demo-cap b { display: block; font-size: 14px; font-weight: 600; color: #f6c27a; margin-bottom: 2px; }
    #demo-card { position: fixed; inset: 0; z-index: 10000; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px;
      background: #15171b; color: #f4f5f7; transition: opacity .6s;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
    #demo-card .logo { font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', sans-serif; font-size: 66px; font-weight: 700; letter-spacing: -0.02em; } #demo-card .logo b { color: #f2a43a; font-weight: 700; }
    #demo-card .tag { font-size: 22px; color: #c9ccd3; } #demo-card .url { font-size: 18px; color: #f2a43a; margin-top: 10px; }`;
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
    el.innerHTML = '<div class="logo">Stand<b>light</b></div>'; el.style.opacity = 1;
    const a = document.createElement('div'); a.className = 'tag'; a.textContent = tag; el.append(a);
    if (url) { const u = document.createElement('div'); u.className = 'url'; u.textContent = url; el.append(u); }
  };
})();
"""

ENCODER_HTML = """<!doctype html><meta charset=utf-8><body style="margin:0;background:#000">
<canvas id=c width=%d height=%d></canvas><img id=bz src="bezel.png" hidden>
<script>
window.encode = async (index, fps, mime) => {
  const c = document.getElementById('c'), g = c.getContext('2d'), bz = document.getElementById('bz'); await bz.decode();
  const O = %d; const draw = im => { g.drawImage(im, O, O, %d, %d); g.drawImage(bz, 0, 0); };
  const frames = index.frames, end = index.end;
  const load = i => fetch('frames/' + frames[i][1]).then(r => r.blob()).then(createImageBitmap);
  const cache = new Map(); const want = i => { if (i < frames.length && !cache.has(i)) cache.set(i, load(i)); };
  for (let i = 0; i < 40; i++) want(i);
  let shown = await cache.get(0); draw(shown);
  // Soundtrack: a real CC0 recording (see THIRD_PARTY_NOTICES), played in real time alongside the frames, faded in and out
  const ac = new AudioContext({ sampleRate: 48000 }); const music = await fetch('music.ogg').then(r => r.arrayBuffer()).then(b => ac.decodeAudioData(b));
  const dest = ac.createMediaStreamDestination(), gain = ac.createGain(), src = ac.createBufferSource();
  src.buffer = music; src.connect(gain).connect(dest);
  const stream = new MediaStream([...c.captureStream(fps).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6e6, audioBitsPerSecond: 160000 });
  const chunks = []; rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  const stopped = new Promise(r => rec.onstop = r);
  rec.start(1000);
  // Normalize: the loudest moment of the part we use peaks at -3 dBFS (a plain volume change, no compression)
  let peak = 1e-6; const used = Math.min(music.length, Math.ceil(end * music.sampleRate));
  for (let ch = 0; ch < music.numberOfChannels; ch++) { const d = music.getChannelData(ch); for (let i = 0; i < used; i++) { const v = Math.abs(d[i]); if (v > peak) peak = v; } }
  const a0 = ac.currentTime + 0.05, V = 0.708 / peak, fadeOut = Math.min(end, music.duration) - 3.5;
  gain.gain.setValueAtTime(0, a0); gain.gain.linearRampToValueAtTime(V, a0 + 1.5);
  gain.gain.setValueAtTime(V, a0 + fadeOut); gain.gain.linearRampToValueAtTime(0, a0 + fadeOut + 3.2);
  src.start(a0);
  const t0 = performance.now(); let cur = 0;
  await new Promise(done => {
    const tick = async () => {
      const t = (performance.now() - t0) / 1000;
      if (t >= end) return done();
      let i = cur; while (i + 1 < frames.length && frames[i + 1][0] <= t) i++;
      if (i !== cur) { shown = await cache.get(i);
        for (let k = cur; k < i; k++) { cache.get(k)?.then(b => b.close()); cache.delete(k); } cur = i; }
      draw(shown); // redraw every tick: a still canvas emits no frames and the MP4 timeline collapses
      for (let k = cur; k < cur + 40; k++) want(k);
      setTimeout(tick, 1000 / fps);
    };
    tick();
  });
  rec.stop(); await stopped; src.stop(); ac.close();
  const blob = new Blob(chunks, { type: mime });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'demo.mp4'; document.body.append(a); a.click();
  return blob.size;
};
</script>""" % (FW, FH, BEZEL + PAD, W, H)


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0)); return s.getsockname()[1]


async def record(p, url, frames_dir):
    exe = os.environ.get("CHROME_PATH")
    # --window-size matters: without it the screencast is cropped to the default window height.
    args = ["--autoplay-policy=no-user-gesture-required", f"--window-size={W},{H}", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"]  # fake mic for the Takes scene
    b = await (p.chromium.launch(executable_path=exe, args=args) if exe else p.chromium.launch(args=args))
    ctx = await b.new_context(viewport={"width": W, "height": H}, device_scale_factor=2, color_scheme="light", permissions=["microphone"])  # fresh profile
    page = await ctx.new_page()
    await page.goto(url); await page.wait_for_timeout(1500)
    await page.evaluate(OVERLAY_JS)
    await page.evaluate("""async () => {
        const D = await import('./js/demo.js'); await D.makeDemo();
        const DB = await import('./js/db.js'); await DB.setSetting('lastBackup', Date.now());
        const T = await import('./js/tour.js'); await T.startTour(0); await new Promise(r => setTimeout(r, 1500)); T.endTour();
        (await import('./js/app.js')).go({ name: 'home' });
    }""")  # build the lesson demo off camera
    await page.evaluate("__card('Your music, in its best light.')")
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
    await page.evaluate("__card('Free · works offline · no account needed', 'ananthsraman.github.io/standlight')")
    await page.wait_for_timeout(OUTRO_S * 1000)
    end = time.monotonic() - wall0
    await cdp.send("Page.stopScreencast"); await page.wait_for_timeout(300)
    await b.close()
    # Screencast timestamps start at the first frame; align the scene marks with them (close enough at 1 frame).
    return {"frames": frames, "end": round(end, 2), "marks": marks}  # the last frame is held to the end


async def encode(p, frames_dir, index, out_mp4):
    exe = os.environ.get("CHROME_PATH")
    args = ["--autoplay-policy=no-user-gesture-required"]  # the soundtrack starts without a click
    b = await (p.chromium.launch(executable_path=exe, args=args) if exe else p.chromium.launch(args=args))
    ctx = await b.new_context(viewport={"width": FW, "height": FH}, accept_downloads=True)
    page = await ctx.new_page()
    async def serve(route):
        path = route.request.url.split("media.localhost/", 1)[1]
        if path == "": return await route.fulfill(body=ENCODER_HTML, content_type="text/html")
        if path == "bezel.png": return await route.fulfill(path=str(frames_dir.parent / "bezel.png"), content_type="image/png")
        if path == "music.ogg": return await route.fulfill(path=str(MUSIC), content_type="audio/ogg")
        await route.fulfill(path=str(frames_dir / path.split("/", 1)[1]), content_type="image/jpeg")
    await page.route("http://media.localhost/**", serve)
    await page.goto("http://media.localhost/")
    index = {"frames": index["frames"], "end": index["end"]}
    async with page.expect_download(timeout=0) as dl:
        size = await page.evaluate("([i]) => encode(i, 30, 'video/mp4;codecs=avc1.640028,mp4a.40.2')", [index])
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


def make_bezel(out):
    """Paper background, a soft shadow and a dark upright iPad body, with a transparent screen to draw the frames under."""
    from PIL import Image, ImageDraw, ImageFilter
    S = 2  # draw at 2x, then downsample for smooth corners
    im = Image.new("RGBA", (FW * S, FH * S), PAPER + (255,))
    body = (PAD * S, PAD * S, (FW - PAD) * S, (FH - PAD) * S)
    sh = Image.new("L", im.size, 0); ImageDraw.Draw(sh).rounded_rectangle((body[0], body[1] + 10 * S, body[2], body[3] + 10 * S), 58 * S, fill=90)
    im.paste((60, 55, 50, 255), None, sh.filter(ImageFilter.GaussianBlur(14 * S)))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle(body, 58 * S, fill=(28, 28, 30, 255), outline=(88, 88, 92, 255), width=2 * S)
    cam = (FW // 2 * S, (PAD + BEZEL // 2) * S); d.ellipse((cam[0] - 5 * S, cam[1] - 5 * S, cam[0] + 5 * S, cam[1] + 5 * S), fill=(48, 48, 52, 255))
    hole = Image.new("L", im.size, 0); o = (BEZEL + PAD) * S
    ImageDraw.Draw(hole).rounded_rectangle((o, o, o + W * S, o + H * S), 20 * S, fill=255)
    im.putalpha(Image.eval(hole, lambda v: 255 - v))
    im.resize((FW, FH), Image.LANCZOS).save(out)


def in_ipad(frame, bezel):
    """One recorded frame, composited inside the iPad frame."""
    from PIL import Image
    out = Image.new("RGB", (FW, FH), (28, 28, 30))  # dark under the screen so its rounded edge has no light seam
    out.paste(frame.convert("RGB").resize((W, H)), (BEZEL + PAD, BEZEL + PAD))
    out.paste(bezel, (0, 0), bezel)
    return out


def make_poster(frames_dir, index, out, scene=2, at=8.2):
    """Poster frame for the video player: brass stamps and a fresh pencil circle on a real Arban page."""
    from PIL import Image
    t = index["marks"][scene] + at
    name = [f for f in index["frames"] if f[0] <= t][-1][1]
    bezel = Image.open(frames_dir.parent / "bezel.png")
    in_ipad(Image.open(frames_dir / name), bezel).save(out, quality=84, optimize=True)


def make_gif(frames_dir, index, out_gif, fps=8, width=440):
    from PIL import Image
    bezel = Image.open(frames_dir.parent / "bezel.png")
    frames, marks = index["frames"], index["marks"]
    times = [f[0] for f in frames]
    pick = lambda t: frames[max(0, sum(1 for x in times if x <= t) - 1)][1]
    imgs = []
    for k, (a, z) in GIF_SCENES.items():
        t = marks[k] + a
        while t < marks[k] + z:
            im = in_ipad(Image.open(frames_dir / pick(t)), bezel)
            imgs.append(im.resize((width, round(width * im.height / im.width)), Image.LANCZOS)); t += 1 / fps
    # one shared palette from frames across all scenes, so small accents (orange, ink colours) survive
    sample = imgs[::max(1, len(imgs) // 12)]
    sheet = Image.new("RGB", (width, sample[0].height * len(sample)))
    for k, im in enumerate(sample): sheet.paste(im, (0, k * im.height))
    pal = sheet.quantize(colors=255, method=Image.Quantize.FASTOCTREE)
    q = [im.quantize(palette=pal, dither=Image.Dither.NONE) for im in imgs]
    q[0].save(out_gif, save_all=True, append_images=q[1:], duration=int(1000 / fps), loop=0, optimize=True)
    return len(q)


def update_pages(seconds, mb):
    """Keep app/demo.html (title, file size) and the README link in step with the new video."""
    import re
    dp = ROOT / "app" / "demo.html"; d = dp.read_text()
    d, n2 = re.subn(r"in \d+ seconds", f"in {seconds} seconds", d)
    d = re.sub(r"\d+-second demo", f"{seconds}-second demo", d)
    d, n3 = re.subn(r"\(MP4, [\d.]+ MB\)", f"(MP4, {mb:.1f} MB)", d)
    assert n2 >= 1 and n3 == 1, "app/demo.html no longer matches the expected layout"
    dp.write_text(d)
    rp = ROOT / "README.md"; rp.write_text(re.sub(r"\d+-second demo", f"{seconds}-second demo", rp.read_text()))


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
            make_bezel(work / "bezel.png")
            print(f"recorded {len(index['frames'])} frames, {index['end']:.1f}s -> {work}")
            size = await encode(p, frames_dir, index, SITE / "standlight-demo.mp4")
            prog = make_progressive(SITE / "standlight-demo.mp4")
            print(f"wrote app/media/standlight-demo.mp4 ({size / 1e6:.1f} MB{', progressive' if prog else ', fragmented'})")
            update_pages(round(index["end"]), (SITE / "standlight-demo.mp4").stat().st_size / 1e6)
    finally:
        server.terminate()
    make_poster(frames_dir, index, SITE / "demo-poster.jpg")
    n = make_gif(frames_dir, index, OUT / "highlights.gif")
    print(f"wrote docs/media/highlights.gif ({n} frames, {(OUT / 'highlights.gif').stat().st_size / 1e6:.1f} MB)")
    if not os.environ.get("KEEP_FRAMES"): shutil.rmtree(work)


if __name__ == "__main__":
    asyncio.run(main())
