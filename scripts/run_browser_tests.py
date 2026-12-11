#!/usr/bin/env python3
"""Run Standlight's in-browser test suite (app/tests.html) headlessly and report the results.

The suite runs inside a real browser against a throwaway IndexedDB database, so it exercises the
same code paths as the app: PDF.js rendering, IndexedDB, the service-worker-free module graph, etc.

    pip install playwright && python -m playwright install chromium
    python scripts/run_browser_tests.py            # exit code 0 = all passed

Set CHROME_PATH to use an existing Chrome/Chromium instead of Playwright's bundled one.
Set BROWSER=webkit to run in WebKit, Safari's engine (python -m playwright install webkit first).
"""
import os, socket, subprocess, sys, time, pathlib, json
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = ROOT / "app"
TIMEOUT_S = int(os.environ.get("TEST_TIMEOUT", "240"))


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def main():
    port = free_port()
    server = subprocess.Popen([sys.executable, str(APP / "serve.py"), str(port)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(150):
            try:
                socket.create_connection(("127.0.0.1", port), timeout=0.2).close(); break
            except OSError:
                time.sleep(0.1)
        else:
            sys.exit(f"The test server didn't start on port {port} within 15 seconds.")
        with sync_playwright() as p:
            if os.environ.get("BROWSER", "chromium") == "webkit":
                # WebKit is Safari's engine: the closest Playwright gets to an iPad.
                # Playwright's WebKit runs as a private session, like Safari's Private Browsing.
                browser = p.webkit.launch()
            else:
                exe = os.environ.get("CHROME_PATH")
                # Audio (metronome, drone) normally waits for a tap; let it start in an unattended run.
                args = ["--autoplay-policy=no-user-gesture-required"]
                browser = p.chromium.launch(executable_path=exe, args=args) if exe else p.chromium.launch(args=args)
            page = browser.new_page(viewport={"width": 1180, "height": 820})
            console_errors = []
            page.on("pageerror", lambda e: console_errors.append(str(e)))
            if os.environ.get("BROWSER") == "webkit":
                page.add_init_script("window.SL_SKIP_RECORDING = true")
            page.goto(f"http://localhost:{port}/tests.html", wait_until="commit")  # the suite reports when it is done
            recent = []  # the last few console lines of any kind, to show what was happening if the page crashes
            page.on("console", lambda m: (m.type == "error" and console_errors.append(m.text), recent.append(m.text), len(recent) > 15 and recent.pop(0)))
            # Poll instead of one long wait, so a crash or a hang can still say which tests had finished.
            seen, deadline, crashed = [], time.time() + TIMEOUT_S, None
            page.on("crash", lambda *_: None)
            while True:
                try:
                    state = page.evaluate("({ done: window.__done === true, results: (window.__results || []).map(r => ({ name: r.name, ok: r.ok, err: r.error || r.err || r.message })) })")
                except Exception as e:
                    crashed = str(e).splitlines()[0]; break
                seen = state["results"]
                if state["done"] or time.time() > deadline: break
                time.sleep(1)
            if crashed or not state.get("done"):
                bad = [r for r in seen if not r["ok"]]
                why = f"The page crashed ({crashed})" if crashed else f"Timed out after {TIMEOUT_S}s"
                print(f"{why}. Finished {len(seen)} tests; the last one was: {seen[-1]['name'] if seen else '-'}")
                for r in bad: print(f"  FAIL  {r['name']}\n        {r.get('err') or ''}")
                if not crashed:
                    print("Test page log: " + page.evaluate("(document.querySelector('#log')?.innerText || '-').slice(-600)"))
                    print("Visible dialog/card: " + page.evaluate("(document.querySelector('.tour-card, .sheet-wrap')?.innerText || '-').slice(0, 300)"))
                print("Page errors:\n  " + "\n  ".join(console_errors[-10:]))
                print("Last console lines:\n  " + "\n  ".join(recent))
                sys.exit(2)
            results = page.evaluate("window.__results")
            browser.close()
    finally:
        server.terminate()

    failed = [r for r in results if not r["ok"]]
    width = max(len(r["name"]) for r in results)
    for r in results:
        mark = "SKIP" if r.get("skipped") else "PASS" if r["ok"] else "FAIL"
        print(f"  {mark}  {r['name']:<{width}}  {r.get('ms', 0):>6.0f} ms" + ("" if r["ok"] else f"\n        {r.get('err')}"))
    print(f"\n{len(results) - len(failed)}/{len(results)} passed")
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
            f.write(f"### Browser tests: {len(results) - len(failed)}/{len(results)} passed\n\n| | Test | Time |\n|---|---|---|\n")
            for r in results:
                f.write(f"| {'✅' if r['ok'] else '❌'} | {r['name']} | {r.get('ms', 0):.0f} ms |\n")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
