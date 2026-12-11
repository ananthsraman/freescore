#!/usr/bin/env python3
"""APP_VERSION in app/js/util.js must be the newest released version in CHANGELOG.md (the release PR bumps both)."""
import re, sys, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
code = (root / 'app/js/util.js').read_text()
m = re.search(r"export const APP_VERSION = '([0-9]+\.[0-9]+\.[0-9]+)';", code)
if not m: sys.exit('check_version: APP_VERSION not found in app/js/util.js')
rel = re.search(r'^## \[([0-9]+\.[0-9]+\.[0-9]+)\]', (root / 'CHANGELOG.md').read_text(), re.M)
if not rel: sys.exit('check_version: no released version in CHANGELOG.md')
if m.group(1) != rel.group(1):
    sys.exit(f'check_version: util.js says {m.group(1)}, CHANGELOG.md newest release is {rel.group(1)}')
print(f'check_version: {m.group(1)} matches CHANGELOG.md')
