#!/usr/bin/env python3
"""Check the service worker's offline app-shell list against the files in app/.

Fails if the list names a file that doesn't exist (the offline install would fail), or if a JS module isn't
listed (that screen would break offline)."""
import pathlib, re, sys

APP = pathlib.Path(__file__).resolve().parent.parent / "app"
sw = (APP / "sw.js").read_text()
shell = re.search(r"const SHELL = \[(.*?)\];", sw, re.S).group(1)
listed = set(re.findall(r"'([^']+)'", shell.split("...[")[0]))
modules = re.search(r"\.\.\.\[(.*?)\]\.map", shell, re.S).group(1)
listed |= {f"js/{m}.js" for m in re.findall(r"'([^']+)'", modules)}
listed = {p.replace("%20", " ") for p in listed if p != "./"}

missing = sorted(p for p in listed if not (APP / p).exists())
unlisted = sorted(str(p.relative_to(APP)) for p in (APP / "js").glob("*.js") if str(p.relative_to(APP)) not in listed)
for p in missing: print(f"listed in sw.js but missing: {p}")
for p in unlisted: print(f"module not cached for offline use: {p}")
print(f"{len(listed)} files in the offline cache list" + ("" if missing or unlisted else ", all present"))
sys.exit(1 if missing or unlisted else 0)
