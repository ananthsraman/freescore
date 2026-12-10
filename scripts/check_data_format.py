"""Fail if docs/DATA_FORMAT.md doesn't describe every name in app/js/format.js (backup keys, setlist item types,
marking types), or the format name and version differ. Keeps the spec a native app would read honest."""
import pathlib, re, sys
ROOT = pathlib.Path(__file__).resolve().parent.parent
js = (ROOT / "app" / "js" / "format.js").read_text()
doc = (ROOT / "docs" / "DATA_FORMAT.md").read_text()
missing = []
for name in ("BACKUP_KEYS", "SETLIST_ITEM_TYPES", "ITEM_TYPES"):
    m = re.search(rf"export const {name} = \[([^\]]*)\]", js)
    if not m: sys.exit(f"format.js: {name} not found")
    for item in re.findall(r"'([^']+)'", m.group(1)):
        if f"`{item}`" not in doc: missing.append(f"{name}: `{item}`")
fmt = re.search(r"BACKUP_FORMAT = '([^']+)'", js).group(1); ver = re.search(r"BACKUP_VERSION = (\d+)", js).group(1)
if f'"{fmt}"' not in doc: missing.append(f"format name {fmt}")
if f"currently `{ver}`" not in doc: missing.append(f"version {ver}")
if missing: sys.exit("docs/DATA_FORMAT.md is missing:\n  " + "\n  ".join(missing))
print("docs/DATA_FORMAT.md covers every backup key, setlist item type and marking type")
