#!/usr/bin/env python3
"""Numbers quoted in README.md and docs/ARCHITECTURE.md must match the code: the module count exactly, the line count within 10%."""
import re, sys, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
mods = sorted((root / 'app/js').glob('*.js'))
lines = sum(len(p.read_text().splitlines()) for p in mods + sorted((root / 'app/css').glob('*.css')))
errs = []
for doc in ['README.md', 'docs/ARCHITECTURE.md']:
    text = (root / doc).read_text()
    for n in re.findall(r'(\d+) (?:native )?ES modules', text):
        if int(n) != len(mods): errs.append(f'{doc} says {n} ES modules; app/js has {len(mods)}')
    for n in re.findall(r'About ([\d,]+) lines', text):
        claimed = int(n.replace(',', ''))
        if abs(claimed - lines) > lines * 0.10: errs.append(f'{doc} says about {n} lines; JS + CSS is {lines:,}')
if errs: sys.exit('check_readme_facts: ' + '; '.join(errs))
print(f'check_readme_facts: {len(mods)} modules, {lines:,} lines: docs agree')
