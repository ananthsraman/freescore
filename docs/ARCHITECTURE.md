# Architecture

Standlight is a static Progressive Web App: an `index.html`, a service worker, 37 native ES modules and a handful of
vendored libraries. There is no build step, bundler or server. The `app/` folder is deployed exactly as it is in the
repository.

```mermaid
flowchart LR
  subgraph Browser["Browser / installed PWA"]
    UI["UI modules<br/>library · viewer · settings · tools"] --> State["db.js<br/>in-memory state + change events"]
    State <--> IDB[("IndexedDB<br/>scores · files · annotations<br/>setlists · bookmarks · settings")]
    UI --> PDF["pdf.js<br/>(PDF.js render + caches)"]
    UI --> XML["musicxml.js<br/>(OSMD → SVG → PNG → pdf-lib)"]
    SW["sw.js<br/>versioned app-shell cache"]
  end
  State <--> Sync["sync.js<br/>per-record merge + tombstones"]
  Sync <--> File[".standlight backup file"]
  Sync <--> Drive["Google Drive (optional)"]
  Hubs["hubs.js / cloudhubs.js"] --> Shared["Shared folders<br/>Drive · Dropbox · OneDrive · hub.json"]
  Hubs --> State
```

## Modules

| Area | Modules |
|---|---|
| Shell & routing | `app.js` (boot, sidebar, router), `boot-guard.js` (startup failure message), `util.js` (DOM builder, sheets, menus, toasts) |
| Data | `db.js` (IndexedDB wrapper, cache, tombstones), `model.js` (folder tree, search, smart rules) |
| Library | `library.js` (home, folders, setlists, search, transposition), `dupes.js` (duplicate finder) |
| Reading | `viewer.js` (layouts, page turns, pedals, Stage Lock), `midi.js` (MIDI pedals, opt-in), `faceturn.js` + `facegesture.js` (face-gesture page turns, opt-in: camera and on-device model; the gesture logic is camera-free and tested with recorded landmarks), `pdf.js` (rendering), `pages.js` (rearrange, crop), `links.js` (jump links, page buttons) |
| Markings | `annotate.js` (editing, live ink), `annotate-draw.js` (pure drawing + stamp library) |
| Practice | `tools.js` (metronome, tuner, drone, recorder), `spots.js` (Practice Spots), `takes.js` (whole-piece and section takes), `dashboard.js` (log, goals), `journal.js` (typed and handwritten journal) |
| Import / export | `importer.js`, `forscore.js` (forScore migration), `musicxml.js`, `export.js`, `find.js` (Find Music: OpenScore/Mutopia search, host allowlist, license gating), `discover.js` (web shortcuts) |
| Data safety | `backup.js` (backups, restore points), `sync.js`, `drive.js`, `hubs.js`, `cloudhubs.js` (Dropbox, OneDrive) |
| Onboarding | `demo.js` (generated demo library), `tour.js` (guided demo), `settings.js` |

Only `app.js`, `db.js`, `util.js`, `model.js`, `library.js`, `importer.js` and `pdf.js` load at startup. Everything else
is loaded with `import()` the first time it's needed.

## Storage

- **IndexedDB** holds everything. Metadata (scores, setlists, bookmarks, folders, settings) is mirrored into in-memory
  `Map`s at startup, so lists and search never wait on the database. Large binary files (PDFs, audio, MusicXML sources)
  stay in the `files` store and are read on demand.
- **Annotations** are keyed by `scoreId:pageUid`. Each page gets a stable UID when it's imported, so rotating,
  reordering, cropping or inserting pages never moves markings onto the wrong page.
- **Persistence:** the app calls `navigator.storage.persist()` at startup, so the browser treats the library as data
  the user cares about rather than a cache it can clear.

## Sync

Every record has an `updatedAt` timestamp, and every deletion records a dated **tombstone**.

1. Before any merge, a **restore point** of the organization and markings is saved, so a sync can always be undone.
2. For each record in the incoming manifest:
   - not present locally → added, unless a newer local tombstone says it was deleted;
   - present on both sides → the side with the newer timestamp wins;
   - tombstoned remotely, and newer than the local edit → deleted locally.
3. Only files missing from this device are downloaded. A Google Drive sync uploads only changed files.

The same merge powers "Restore › Sync" (from a backup file) and "Sync Now with Google Drive". It has tests for
both directions, for deletions, and for a restore not being undone by tombstones left over from earlier.

## Shared Hubs

A hub source produces a listing of `{ key, path, title, version, fetch() }`. One generic `syncHub` then:
adds new items, updates changed ones **in place** (same score ID, so markings, bookmarks and setlist entries survive),
moves removed items to Recently Deleted, and leaves alone anything the user deleted locally.

Sources: `hub.json` on any website, public Google Drive folders, and Dropbox or OneDrive shared folders.
Dropbox and OneDrive use **OAuth 2 with PKCE**, which works in the browser with no client secret. Access tokens are
kept **in memory only**. Every request is checked against an allowlist of the provider's API and download hosts, and
names in listings are cleaned up before they're used as folder paths.

## Rendering & ink

- PDF pages are rendered with PDF.js into a cache keyed by page and size. The viewer reserves room for whichever
  toolbar is docked, so the page is never covered.
- While drawing, the stroke in progress goes onto a separate **live canvas**, using `getCoalescedEvents()` for full
  Pencil resolution. On pen-up it's committed to the page's vector item list and saved immediately. A save also happens
  on `visibilitychange` and `pagehide`, so switching apps can't lose a stroke.

## MusicXML

`.mxl` files are unzipped by reading `META-INF/container.xml`. OSMD renders SVG pages, which are expanded to their
content's bounding box (so titles above the page edge aren't clipped), rasterized at about 190 dpi and combined into a
PDF with pdf-lib. The original XML is stored next to the PDF, so a transposition re-engraves from the source
(`TransposeCalculator`). The new copy is linked to the original as a related score.

## Security model

| Threat | Mitigation |
|---|---|
| Injected script from imported titles, hub data, or files | All UI text goes through `textContent`. A strict CSP: `script-src 'self'` (plus Google sign-in), no `unsafe-inline` or `unsafe-eval`, `object-src 'none'`, `base-uri 'self'`. |
| `javascript:` or `data:` links in page buttons or shared content | `safeOpen()` only allows http(s), mailto and tel, and opens with `noopener,noreferrer`. |
| Hostile shared-hub listings | Type checks, length limits and path cleaning. Only expected fields are used. |
| Token theft | OAuth tokens live only in memory and are never written to storage. The PKCE verifier lives in `sessionStorage` for the one redirect, then is deleted. |
| Unexpected network calls | Provider host allowlists. The test suite checks that import, conversion, transposition and backup make **no** requests to other origins. |

## Testing

`app/tests.html` runs 120 tests in a real browser against a throwaway database (`standlight-test`), so a real library is
never touched. They cover PDF, image, ChordPro, zip and MusicXML import; forScore plist parsing; search and smart rules;
duplicates; every reader layout; pedal debounce; Stage Lock; per-movement tempos; pen-stroke accuracy; annotation
anchoring; export; backup and restore; sync merges; the demo tour; Dropbox and OneDrive hubs against simulated APIs; the
security checks above; and render time for a 2,000-score library.

CI (`.github/workflows/ci.yml`) runs the suite headlessly with Playwright on every push and pull request, in Chromium and, on a macOS runner, in WebKit (Safari's engine; the two tests that record audio are skipped there, since the runner has no audio device), and posts a
results table to the job summary. Each test has a 60-second timeout, so a stuck test fails clearly instead of hanging
the run.

## Decisions

**No build step.** Native ES modules are fast enough on modern Safari and Chrome, make the code easy to read, and keep
the deployed files identical to the source.

**No built-in music recognition (OMR).** I prototyped on-device OMR with the open-source *oemer* engine and measured it
against pages where every note was known:

| Test page (computer-engraved, ideal conditions) | Notes fully correct (pitch and rhythm) | Pitch correct |
|---|---|---|
| 16-bar melody, clean | ~64% | ~70% |
| Etude with accidentals and sixteenths, clean | ~22% | ~67% |
| Same melody, simulated photocopy | ~54% | ~60% |

The neural-network stage took 2–10 minutes per page on a laptop and needed a 110 MB model download. A transposed part
with a third or more of its notes wrong is worse than no part, so the app instead guides the user through dedicated
recognition apps and then imports and links the resulting MusicXML.

**Network-first service worker.** Musicians need fixes to arrive straight away, so the app tries the network first
and falls back to the cache when offline. A new cache version replaces the old one atomically.
