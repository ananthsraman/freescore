#!/usr/bin/env python3
"""App text states facts and observations; it doesn't give advice or orders.

Flags advice phrases inside string literals in app/js ("make sure", "you should", "don't forget", "— try 120!" …).
Error-recovery wording ("try again", "try reloading") and how-to text for a control ("Tap to type") are allowed.
"""
import pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
ADVICE = [
    r"\bmake sure\b", r"\bbe sure to\b", r"\byou should\b", r"\byou must\b", r"\bdon[’']t forget\b", r"\bremember to\b",
    r"\bconsider (?:adding|using|practicing|playing)\b", r"\bkeep (?:practicing|playing|going|it up)\b", r"\bgreat job\b",
    r"[—-] try (?:\d|\$\{)",                             # "3 clean in a row — try 120!"
    r"\bfirst, then try again\b", r"\binstall (?:to|on) (?:the )?home screen first\b",
]
PAT = re.compile("|".join(ADVICE), re.I)
# "try tapping …" is advice; "try exporting it again" after an error is recovery, which is allowed
TRY_ING = re.compile(r"\btry (?!again\b|reloading\b)\w+ing\b", re.I)
STRING = re.compile(r"'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`|\"(?:[^\"\\\n]|\\.)*\"")

problems = []
for f in sorted((ROOT / "app" / "js").glob("*.js")):
    for n, line in enumerate(f.read_text().splitlines(), 1):
        code = line.split("//", 1)[0] if not re.search(r"['\"`][^'\"`]*//", line) else line
        for m in STRING.finditer(code):
            t = m.group(0)
            if PAT.search(t) or (TRY_ING.search(t) and not re.search(r"\bagain\b", t, re.I)):
                problems.append(f"{f.relative_to(ROOT)}:{n}: {m.group(0)[:100]}")
if problems:
    print("App text should state facts, not give advice:\n  " + "\n  ".join(problems))
    sys.exit(1)
print(f"check_wording: no advice phrases in {len(list((ROOT / 'app' / 'js').glob('*.js')))} modules")
