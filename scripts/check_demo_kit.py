#!/usr/bin/env python3
"""Every file in app/demo-kit/ (demo scores) and scripts/media/ (the demo video's soundtrack) must be credited, with its licence, in THIRD_PARTY_NOTICES.md.

Keeps the demo honest: only real, public-domain music, with its source written down."""
import pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
notices = (ROOT / "THIRD_PARTY_NOTICES.md").read_text()
rows = {}
for line in notices.splitlines():
    if line.startswith("| `"):
        cells = [c.strip() for c in line.strip("|").split("|")]
        for f in re.findall(r"`([^`]+)`", cells[0]): rows[f] = cells[-1]
bad = []
for f in sorted(p.name for d in ("app/demo-kit", "scripts/media") for p in (ROOT / d).iterdir() if p.is_file()):
    lic = rows.get(f)
    if not lic: bad.append(f"{f}: not credited in THIRD_PARTY_NOTICES.md")
    elif lic not in ("Public Domain", "CC0"): bad.append(f"{f}: licence '{lic}' is not public domain / CC0")
for b in bad: print(b)
print(f"{len(rows)} credited demo files" + ("" if bad else ", all present and public domain"))
sys.exit(1 if bad else 0)
