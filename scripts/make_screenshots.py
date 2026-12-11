#!/usr/bin/env python3
"""Regenerate the README screenshots from a fresh, demo-only library (no personal data).

    python scripts/make_screenshots.py      # writes docs/screenshots/*.png
"""
import os, socket, subprocess, sys, time, pathlib
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "screenshots"

def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0)); return s.getsockname()[1]

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    port = free_port()
    server = subprocess.Popen([sys.executable, str(ROOT / "app" / "serve.py"), str(port)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    try:
        with sync_playwright() as p:
            exe = os.environ.get("CHROME_PATH")
            args = ["--autoplay-policy=no-user-gesture-required"]
            b = p.chromium.launch(executable_path=exe, args=args) if exe else p.chromium.launch(args=args)
            # iPad Air held upright (portrait), retina: how most musicians use it on a stand
            page = b.new_context(viewport={"width": 820, "height": 1180}, device_scale_factor=2, color_scheme="light").new_page()
            page.goto(f"http://localhost:{port}/")
            page.wait_for_timeout(1500)
            page.evaluate("""async () => {
                const D = await import('./js/demo.js'); await D.makeDemo();
                const DB = await import('./js/db.js'); await DB.setSetting('lastBackup', Date.now()); // hide the backup reminder banner
                const T = await import('./js/tour.js'); await T.startTour(0); await new Promise(r => setTimeout(r, 1500)); T.endTour();
                const A = await import('./js/app.js'); A.go({ name: 'home' });
            }""")
            page.wait_for_timeout(1500)
            hide = "document.querySelectorAll('.tour-card, .toast').forEach(e => e.style.visibility = 'hidden')"
            page.evaluate(hide); page.screenshot(path=OUT / "home.png")

            def tour_shot(title, name, wait_ms):
                # steps are found by title, so adding a tour step doesn't shift which screen is captured
                step = page.evaluate("t => import('./js/tour.js').then(T => T.__steps().findIndex(s => s.title === t))", title)
                if step < 0: sys.exit(f"make_screenshots: no tour step titled {title!r}")
                page.evaluate(f"import('./js/tour.js').then(T => T.startTour({step}))")
                page.wait_for_timeout(wait_ms); page.evaluate(hide)
                page.screenshot(path=OUT / f"{name}.png")
            tour_shot("Markings", "annotate", 3500)                    # brass stamps + pen tools
            tour_shot("Practice Spots", "practice-spots", 3000)        # Practice Spots tempo ladder
            tour_shot("Lesson notes", "journal", 2500)                 # journal panel beside the music
            tour_shot("Nothing gets lost", "backup", 2500)             # backup, restore and sync
            tour_shot("MusicXML transposition", "transpose", 1200)     # transpose dialog on the concert-pitch part
            page.wait_for_timeout(3000); page.evaluate(hide); page.screenshot(path=OUT / "reader-bflat.png")
            page.evaluate("import('./js/tour.js').then(T => T.endTour())")
            b.close()
    finally:
        server.terminate()
    print("wrote", ", ".join(sorted(f.name for f in OUT.glob("*.png"))))

if __name__ == "__main__":
    main()
