<div align="center">

<img src="app/icons/icon-192.png" width="88" alt="Standlight icon">

# Standlight

***Your music, in its best light.***

A free, offline-first sheet-music reader and practice studio for iPad and the web.

Read and mark up the PDFs you already play from, keep them in real folders, turn pages with a tap or a pedal,
run setlists on stage, and practice hard passages with a tempo ladder. Free, offline, no account; everything stays on your device.
Got a MusicXML part? It transposes in one tap, too.

[![Tests](https://github.com/ananthsraman/standlight/actions/workflows/ci.yml/badge.svg)](https://github.com/ananthsraman/standlight/actions/workflows/ci.yml)
[![Deploy](https://github.com/ananthsraman/standlight/actions/workflows/pages.yml/badge.svg)](https://github.com/ananthsraman/standlight/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![No build step](https://img.shields.io/badge/build-none-brightgreen)
![PWA](https://img.shields.io/badge/PWA-offline%20ready-5a0fc8)

**[Open the app →](https://ananthsraman.github.io/standlight/)** &nbsp;·&nbsp; **[Watch the 103-second demo ▶](https://ananthsraman.github.io/standlight/demo.html)** &nbsp;·&nbsp; [Take the interactive tour](https://ananthsraman.github.io/standlight/#tour) &nbsp;·&nbsp; [User guide](docs/USER_GUIDE.md) &nbsp;·&nbsp; [Architecture](docs/ARCHITECTURE.md) &nbsp;·&nbsp; [Data format](docs/DATA_FORMAT.md)

<a href="https://ananthsraman.github.io/standlight/demo.html"><img src="docs/media/highlights.gif" width="440" alt="Animated highlights on an iPad: a pedal page turn in a setlist, pencil markings with brass stamps on Arban's First Studies, and a Practice Spot stepping the tempo up from 76 to 81"></a>

<sub>Highlights from the <a href="https://ananthsraman.github.io/standlight/demo.html">captioned demo video</a>, recorded automatically from the built-in tour.</sub>

</div>

<table>
  <tr>
    <td width="33%"><img src="docs/screenshots/home.png" alt="Library home screen on an upright iPad: setlists, tools and recently added scores"></td>
    <td width="33%"><img src="docs/screenshots/annotate.png" alt="Pen tools and the winds &amp; brass stamp set over an Arban page"></td>
    <td width="33%"><img src="docs/screenshots/practice-spots.png" alt="Practice Spot panel with tempo ladder on Arban No. 28"></td>
  </tr>
  <tr>
    <td align="center"><sub>Library, setlists and tools</sub></td>
    <td align="center"><sub>Pencil markings and brass stamps</sub></td>
    <td align="center"><sub>Practice Spots: a tempo ladder for hard passages</sub></td>
  </tr>
  <tr>
    <td width="33%"><img src="docs/screenshots/journal.png" alt="Journal panel beside Arban No. 28: typed lesson notes and a handwritten crescendo hairpin"></td>
    <td width="33%"><img src="docs/screenshots/reader-bflat.png" alt="Minuet in G engraved from MusicXML and transposed for B-flat trumpet"></td>
    <td width="33%"><img src="docs/screenshots/backup.png" alt="Backup and Restore screen: one-file backups that include every PDF, and undoable sync"></td>
  </tr>
  <tr>
    <td align="center"><sub>A journal you can type or handwrite in</sub></td>
    <td align="center"><sub>MusicXML parts transposed in one tap</sub></td>
    <td align="center"><sub>Backups that include every PDF; sync you can undo</sub></td>
  </tr>
</table>

<sub>Screenshots show an iPad held upright, the way it sits on a music stand: one whole page at a time.</sub>

## Features

| | |
|---|---|
| **Reading** | Two-up pages, half-page turns, an optional next-page preview strip, continuous scroll, crop and rotate, D.C./D.S. jump links, rehearsal-mark jumps ("go to letter F"), Bluetooth pedals with a double-turn guard, a Stage Lock that ignores stray taps, and an opt-in Performance mode for setlists that keeps the screen awake, hides messages and shows the next piece on the last page. |
| **Folders** | Real nested folders, like the Files app. Importing a zip, a folder, a Google Drive folder or a Shared Hub keeps its folder structure, and one score can appear in several folders without being copied. |
| **Markings** | Pressure-sensitive pens and highlighter, shapes, text, layers and about 160 stamps (including stacked valve fingerings, mutes and T-K tonguing). Saved the moment the pen lifts. |
| **Practicing** | Takes of the whole piece or any section (pages follow playback, star your best, compare latest with best), Practice Spots with a tempo ladder and their own takes, a metronome that follows each movement's tempo, drone, tuner, recorder, a practice log with goals, and a journal you can type or handwrite in. |
| **Library** | Smart setlists, dated notes on scores and setlists, a duplicate finder and an import-time duplicate check, Find Music (search OpenScore, Mutopia, IMSLP and CPDL; plus CC0 MusicXML from OpenScore as a bonus), and import from forScore backups. |
| **Your data** | One-file backups that include every PDF, daily restore points, two-way device sync (newest edit wins, undoable), and Shared Hubs from Google Drive, Dropbox or OneDrive folders. |
| **Accessibility** | Every control has a VoiceOver name, and each page turn is announced with its page number and the section that starts there. The library and reader work fully from a keyboard or switch control, with a visible focus ring (press **?** in the reader for the shortcuts). Text meets WCAG AA contrast in the light and dark themes, and layouts fit every iPad window size, from Slide Over to Stage Manager. Touch controls are at least 44 pt, and with Reduce Motion on nothing slides or zooms. |
| **Privacy** | No account, no ads, no tracking. Nothing leaves the device unless you back up, sync or share. |
| **MusicXML (bonus)** | If a part does come as `.musicxml` or `.mxl`, it is engraved into pages you can mark up, and re-engraved in one tap for B♭, E♭ or F instruments. PDFs and scans get a guided conversion. |

## Engineering highlights

- **No build step, no framework.** About 9,900 lines of vanilla JavaScript and CSS across 37 native ES modules, with
  lazy `import()` for anything not needed at startup. Vendored libraries: PDF.js, pdf-lib, fflate and
  OpenSheetMusicDisplay.
- **Offline-first PWA.** Network-first service worker with a versioned app-shell cache, IndexedDB for all data, and a
  persistent-storage request so iPadOS doesn't evict the library.
- **Sync that can't silently lose work.** Every record carries `updatedAt`. Merges are per record (newest wins),
  deletions travel as dated tombstones, and a restore point is saved before every merge. Google Drive sync only
  transfers files that changed. See [ARCHITECTURE.md](docs/ARCHITECTURE.md#sync).
- **Low-latency ink.** The stroke in progress is drawn on its own overlay canvas from coalesced pointer events and
  committed on pen-up. Markings are anchored to stable page IDs (not page numbers), so reordering or cropping pages
  can't scatter them, and they are flushed on `visibilitychange` and `pagehide`.
- **MusicXML pipeline.** OSMD engraves to SVG, which is fit to its content, rasterized and packed into a PDF with
  pdf-lib. The source XML is kept, so any transposition is a re-engrave, not an image edit.
- **Security by default.** A strict Content Security Policy (no inline or `eval`'d script), a link opener that only
  allows web addresses and uses `noopener`, sanitized third-party hub data, and OAuth with PKCE for
  Dropbox and OneDrive: tokens live in memory only, and only allowlisted API hosts are contacted.
- **Tested in a real browser.** 132 tests run in a real browser against a throwaway database, covering import, sync
  rules, every reader layout, pen accuracy, backup and restore, cloud hubs (against simulated APIs) and security
  checks. CI runs them headlessly with Playwright on every pull request, in Chromium and in WebKit (Safari's engine).
- **Decisions backed by measurements.** In-app music recognition was prototyped and then rejected:
  [on clean test pages it got only 22–64% of notes fully right, at minutes per page](docs/ARCHITECTURE.md#decisions),
  so the app hands off to dedicated tools instead.

## Run it locally

```bash
git clone https://github.com/ananthsraman/standlight.git
cd standlight
python3 app/serve.py          # http://localhost:8765
```

Run the test suite headlessly, as CI does:

```bash
pip install playwright && python -m playwright install chromium
python scripts/run_browser_tests.py
```

Or open http://localhost:8765/tests.html to watch the tests run in the browser.

## Project layout

```
app/                  the whole web app; deployed as-is to GitHub Pages
  index.html          app shell + Content Security Policy
  sw.js               service worker (offline cache)
  js/                 37 ES modules (see docs/ARCHITECTURE.md)
  css/app.css         all styling, light and dark
  vendor/             PDF.js, pdf-lib, fflate, OpenSheetMusicDisplay
  tests.html, tests/  in-browser test suite
  demo.html, media/   the 103-second demo video page
scripts/              headless test runner, screenshot and demo-video generators
docs/                 user guide, architecture notes, screenshots, README GIF
.github/              CI, Pages deployment, issue and PR templates
```

## Roadmap

- [ ] Confirm the Dropbox/OneDrive sign-in redirect on an installed iPad home-screen app (steps: [docs/IPAD_SIGNIN_TEST.md](docs/IPAD_SIGNIN_TEST.md))
- [x] Optional password-encrypted backups (AES-256-GCM, on the device)
- [x] MIDI pedal page turning where the browser supports it (Chrome and Edge; not Safari on iPad)
- [ ] Localization

## Acknowledgements

Built with [PDF.js](https://mozilla.github.io/pdf.js/), [pdf-lib](https://pdf-lib.js.org/),
[fflate](https://github.com/101arrowz/fflate) and [OpenSheetMusicDisplay](https://opensheetmusicdisplay.org/).
Demo music (Arban, Bach, Clementi, Tallis and the *Minuet in G*) is real public-domain repertoire from the
[Mutopia Project](https://www.mutopiaproject.org) and [IMSLP](https://imslp.org); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for each source.
Developed with the help of [Claude Code](https://claude.com/claude-code).
Standlight is an independent project and isn't affiliated with forScore or any other app mentioned here.

## License

[MIT](LICENSE). Third-party components keep their own licenses: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
