#!/usr/bin/env python3
"""The reader's keyboard table in docs/USER_GUIDE.md must list exactly the keys viewer.js handles."""
import re, sys, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
code = (root / 'app/js/viewer.js').read_text()
m = re.search(r"const map = \{(.*?)\n  \};", code, re.S)
if not m: sys.exit('check_keyboard_docs: could not find the reader key map in viewer.js')
code_keys = set(re.findall(r"(?:^|[\s,{])([A-Za-z]+): \(\) =>", m.group(1))) | set(re.findall(r"'([^']+)': \(\) =>", m.group(1)))
guide = (root / 'docs/USER_GUIDE.md').read_text()
t = re.search(r"<!-- reader-keys.*?-->(.*?)<!-- /reader-keys -->", guide, re.S)
if not t: sys.exit('check_keyboard_docs: reader-keys table missing from USER_GUIDE.md')
doc_keys = set()
for row in re.findall(r"^\| ([^|]+) \|", t.group(1), re.M):
    for k in row.split('/'):
        k = k.strip()
        if k in ('Key', '---'): continue
        doc_keys.add(k.lower() if len(k) == 1 else k)
missing, extra = code_keys - doc_keys, doc_keys - code_keys
if missing or extra:
    sys.exit(f'check_keyboard_docs: guide is out of sync with viewer.js. Undocumented: {sorted(missing)}; documented but not handled: {sorted(extra)}')
print(f'check_keyboard_docs: {len(code_keys)} reader keys documented')
