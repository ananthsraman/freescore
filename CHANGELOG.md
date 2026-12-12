# Changelog

All notable changes are listed here. Format: [Keep a Changelog](https://keepachangelog.com/), versioning: [SemVer](https://semver.org/).

## [Unreleased]

### Added
- A second historical scan in *Sample Music*: Arban's *First Studies* Nos. 1–14 from Carl Fischer's 1893 printing (plate 3654, scan from archive.org via IMSLP), in *Demo › Brass*, with a bookmark for each group of studies. The tour still uses the modern engraving of the same studies, so the two can be compared.

### Fixed
- With a score open, the page title still read "Standlight" and the reader had no name for VoiceOver. The title is now the score's ("Sonata in G – Standlight") while it's open, and the reader is VoiceOver's named main area.
- The page overview (*All pages*, key O) couldn't be used with VoiceOver or the keyboard: its pages weren't buttons, and Tab couldn't reach them. Each page is now a button named by number (and flag), the open page is marked and has focus, and Enter or Space opens a page.
- VoiceOver said nothing when a page turned (by pedal, swipe or key), so a page turn couldn't be confirmed without looking. Each turn is now announced, for example "Page 3 of 6, Courante" when a bookmark starts there.
- On touch screens the pen toolbar's *Done* button was 40 pt tall, the one control there under 44. It now matches the tools beside it.
- In a narrow window (Split View, Slide Over), settings rows with several choices squeezed their labels to a few letters, and the *Dim* page colour went off the edge. The choices now move under the label when a row is too narrow, and a long set wraps.
- A closed sidebar (the default on an upright iPad) was only moved off-screen: Tab and VoiceOver still went through its 20-odd items before reaching the library. It is now skipped while closed, and closing it moves focus to the Sidebar button.
- VoiceOver could not use the reader's page strip: the thumbnails were not buttons, and a bookmarked page read only as its bookmark name. Each thumbnail is now a button named by page number, bookmark and flag (for example "Page 3, Allemande, flagged"), and the open page is marked as current.

## [1.13.2] - 2026-12-11

### Fixed
- On touch screens, buttons in the reader's toolbars, the pen tools, menus and the sidebar are at least 44 × 44 pt, Apple's minimum for a reliable tap. They were 38 to 42. Mouse and trackpad layouts are unchanged.
- The pen toolbar only ever used half the screen width, so it wrapped into three or more rows and pushed the music down. It now uses the full width: two rows on an upright iPad instead of three, which gives the music 42 px more room while annotating.
- With Reduce Motion on, only page turns stopped moving. Now these stop moving too: sheets fade in instead of scaling, the sidebar, reader toolbars, messages and switches no longer slide, continuous scroll jumps instead of gliding, and the Try face gestures result doesn't pulse. Plain fades stay.

## [1.13.1] - 2026-12-11

### Fixed
- With *Try face gestures* open, leaving the app (Home, app switcher, lock) left the camera on in the background. The sheet now closes and the camera turns off, as when a score is closed.
- A page with no stored file showed a raw database error (“Failed to execute 'get' on 'IDBObjectStore'…”). It now shows the usual “File missing from storage”.

## [1.13.0] - 2026-12-11

### Added
- Settings › About shows the version number (for example *Standlight 1.12.1*).

### Fixed
- *Check for update* always said “You have the latest version”, even when it had just found a new one. New versions start installing straight away, and it only looked for one waiting. It also said that when the check failed offline. It now says whether a new version is downloading, the current one is the latest (with its number), or the check didn't complete.

## [1.12.1] - 2026-12-11

### Fixed
- The *Standlight updated* message could pop up over the music while reading and disappear after 6 seconds. In performance mode it wasn't shown at all, so the update went unannounced. It now waits until no score is open, stays up for 15 seconds, and still has its Reload button.
- The Home Screen app on iPad could go days without noticing a new version. It mostly resumes from the background, and the browser only looks for updates when the app loads. Now it also looks when it comes back to the front or back online, at most every 30 minutes, and shows the usual *Standlight updated · Reload* message when one is ready.

## [1.12.0] - 2026-12-11

### Added
- Reader shortcuts: **J** opens Jump To and **I** opens Import Music. They're listed under **?** and in the user guide, which now also describes how menus and sheets work from the keyboard.

### Fixed
- While annotating in the Home Screen app, the pen toolbar covered the top 16 px or so of the music. The space kept clear for it left out the status bar's height. The page is now laid out below wherever the toolbar actually ends, or above it when docked at the bottom.
- Continuous scroll in the Home Screen app: the first page, and any page jumped to, started under the iPad's status bar. The 1.10.0 fix only covered page-by-page reading. Scroll mode now leaves the status bar's height above the page, and the home indicator's below the last one.

## [1.11.0] - 2026-12-11

### Added
- Jump To lists the most recently opened scores before anything is typed (it used to start empty), leaving out the score already open. Enter in its search box opens the first result.
- Settings › Page Turning › *Try face gestures*: a sheet that shows Forward or Back for each wink or head turn it sees, with a count, without turning pages. It uses the same camera, model and calibration as the reader. Closing the sheet turns the camera off.

## [1.10.1] - 2026-12-11

### Fixed
- Pop-up menus (Tools, Library, Bookmarks and the others) couldn't be used from a keyboard: focus stayed on the button behind, and arrow keys turned the page underneath. Now a menu opened from the keyboard puts focus on its first item. Up and Down, Home and End move between items, Escape closes it and returns to the button, and Tab closes it. Screen readers announce it as a menu. A menu opened by tap looks the same as before.
- Keyboard in sheets opened from the reader: Escape did nothing while typing in a search box (Jump To). When it did close a sheet, it removed the bottom one without the usual close, so focus wasn't returned. Enter and Space on rows (the import options, Jump To results) did nothing. Now Escape closes the nearest menu or the top sheet, and Enter or Space opens the focused row.
- With a keyboard, Tab moved out of an open sheet (Import, Jump To, Settings panels and others) to the page behind it. Sheets are now dialogs: focus moves into a sheet when it opens and Tab wraps around inside it. Screen readers announce each sheet by its title.
- The reader's Library menu ended in an empty divider under a "Recent" title when no other score had been opened. Both now appear only when there are recent scores.

## [1.10.0] - 2026-12-11

### Added
- Import from inside the reader: *Import Music…* in the reader's Library menu, Tools menu and Jump To sheet. It opens the usual import options over the music, and the imported score opens when it's in. Options that move to another screen (Google Drive, Find Music, Switch from forScore) close the reader first.

### Fixed
- In the Home Screen app, the top of the music could sit under the iPad's status bar (clock, battery): pages were centered on the whole screen, including that strip. It showed with pages taller than US Letter, such as A4 or many scans, and with fit-width in landscape, which put the page right at the top edge. Pages are now laid out between the status bar and the home indicator. Nothing changes in a browser tab.
- Pages shook when turning: the default slide animation started the new page 40 px to the side and snapped it back. The default is now a crossfade, in which the page doesn't move and the outgoing page stays underneath until the new one is in. *Slide* is now a full page width. With Reduce Motion on, pages turn instantly.

## [1.9.0] - 2026-12-11

### Added
- Face-gesture page turns (opt-in, Settings › Page Turning › Face gestures): a wink (right forward, left back) or a head turn, read by the front camera with an on-device face model. Off by default; camera frames are not shown, stored or sent; the camera is on only while a score is open, with a label in the reader. The model (about 3 MB) downloads on first use and is kept for offline use across updates. No change to the Content Security Policy.
- Lasso select: with Select, a loop drawn around markings selects them (a straight diagonal drag still makes a box). A corner handle resizes the selection in proportion, including line widths, stamps and text, and undo reverses it.
- A stylus's eraser end (Surface Pen, Wacom and similar) erases score markings for that stroke, with any tool selected; the journal already did this.

### Fixed
- The Eraser missed the middle of long straight lines, such as ruler lines: it only checked the points a line was recorded with. It now checks the whole line.

## [1.8.0] - 2026-12-11

### Fixed
- The eraser-shaped button was Whiteout, which paints white over the printed music. The eraser icon now belongs to the Eraser, which removes markings only; Whiteout has its own icon and says what it does.

### Added
- Writing on a page with an Apple Pencil opens the pen tools and draws that stroke, without the pen button first. Not while Stage Lock is on; *Settings › Annotation* turns it off.

### Changed
- Tone: app text reports results calmly, without cheering or exclamation marks. Ten more messages that gave orders now say what is so; for example "Set up Google Drive in Settings first" became "Needs Google Drive set up in Settings", and "Open a score first" became "No score is open". The wording check now also flags exclamation marks, cheering words, orders ending in "first", and questions answered with an order.
- Wording: a few remaining messages gave instructions or suggestions (a Practice Spot's "try 120!", the storage protection note, a tour hint, two empty states, a hub sign-in message). They now state what is so. A new CI check flags advice phrases in app text.

## [1.7.1] - 2026-12-11

### Changed
- The test suite now also runs in WebKit, Safari's engine, on every pull request (all tests pass there; the two that record audio are skipped on the CI machine).

### Fixed
- In Safari's Private Browsing, importing a PDF (or saving a take or audio track) failed, because private sessions can't keep files in the browser's database. Files are now stored as raw bytes there, and open as usual.

## [1.7.0] - 2026-12-10

### Added
- **Journal handwriting:** an *Eraser* that removes whole strokes (a stylus's eraser button works too), *Undo* that also brings erased strokes back, and palm rejection: once a pen has been used, a resting hand doesn't draw and a finger scrolls. The handwriting toolbar wraps on narrow screens.
- **Score Info › Journal** opens the journal entries linked to that piece, and shows how many there are.

### Fixed
- Accessibility: closing any sheet hands focus back to what opened it. The reader's journal panel takes focus when it opens (the text box with a keyboard or mouse, the panel itself on touch). Journal rows and the handwriting area have screen-reader names.

## [1.6.0] - 2026-12-10

### Added
- **Tour and demo video:** a *Lesson notes* step. The demo now includes a lesson entry (typed notes and a handwritten crescendo hairpin) linked to the Arban studies, opened beside No. 28.
- **Journal sharing and export:** share one entry (its text, plus handwriting as a picture), or export the whole journal, or one piece's entries, as a single web page that opens anywhere and prints to PDF.

### Fixed
- Reopening a saved journal entry showed an empty text box, and typing in it replaced the earlier text. Entries now open with their text.
- The journal panel's "Edited" stamp is shorter, so the date stays on one line.

## [1.5.0] - 2026-12-10

### Added
- **Journal:** dated entries you type, write by hand (Apple Pencil, stylus or finger), or both. Link an entry to pieces. In the reader, *… › Journal Entry* opens a panel beside the music with that piece's earlier entries. Entries save as you go, appear in *Search everything*, and are included in backups, syncs and restore points. Nothing prompts you to write. (Storage upgrade: the database adds a `journal` store; existing data is untouched.)

### Fixed
- On a phone, a blank journal entry starts with at least 240 px of handwriting space instead of a short strip.
- Settings and Backup say "this device" instead of "this iPad", since Standlight also runs on phones and computers. "Match iPad" is now "Match system", and "iPad turned sideways" is now "Turned sideways (landscape)". The startup message lists the supported browsers. The storage note states Safari's actual 7-day rule.
- Erase Everything no longer says "Back up first!" or "Make sure you have a backup". The second confirmation shows when the last backup was made on this device. The restore option "Sync (recommended for your other device)" is now "Sync (for a backup from your other device)".
- Find Music says plainly when you're offline ("You're offline. Searching the online libraries needs a connection…") instead of showing "Failed to fetch" errors, and it doesn't try the network. An empty search now says "Nothing found for “…”" instead of advising what to type.

## [1.4.1] - 2026-12-10

### Added
- **The demo video has music:** a real recording of Bach's Prelude in C major (BWV 846), played by Kimiko Ishizaka and released CC0. It's credited in THIRD_PARTY_NOTICES, and CI checks the credit.

### Fixed
- While a score is open, Tab and screen readers no longer wander into the library hidden behind it. Focus moves between the reader's own controls and any open tool panels.
- Takes works from the keyboard. Opening the panel puts focus in it, and focus stays on Record/Stop while recording. Before, the once-a-second timer moved focus away, so a keyboard user could start a take but not stop it.
- Screen readers announce the tour's step dots by name ("Step 3 of 12: Markings") and mark the current step. They used to say only "button".
- Practice Spots, the tuner and MusicXML conversion state facts instead of giving advice. For example, "Three misses — try one step slower" is now "Three misses in a row at 60 BPM", and "Three clean — ready for 65?" is now "Three clean in a row · next step: 65 BPM". The user guide no longer claims one way of practicing is better.
- The Practice Dashboard only states facts. The heading "Keep these fresh (not played in 3+ weeks)" is now "Not played in 3+ weeks", and the tour describes the practice log the same way.
- On a phone, opening a tool panel (metronome, tuner, drone, Takes…) shrinks the others to their title bar, so several tools no longer stack up and cover the music. They keep running, and on an iPad or computer nothing changes.
- On a phone, the Practice Dashboard's 6-month grid now opens on the current week instead of six months ago.

## [1.4.0] - 2026-12-10

### Changed
- **Reopening the app picks up exactly where you were:** the open score and page, the bookmark, and your place in a setlist (or list), or the library page you were on if no score was open. A score you closed yourself isn't reopened, and anything deleted since is skipped.
- **The tour is a tour of the app now, not a script.** Each card explains the feature it shows, with no "Say" lines and no comparisons. It covers more of the app in 12 steps: library, page turns (including MIDI pedals), markings, per-section tempo, Practice Spots, **Takes**, drone and tuner, **practice log**, **Find Music**, backups (including password backups), MusicXML and Shared Hubs. The demo video follows it, with a new scene that records a take.

### Added
- **Takes for the whole piece or any section.** In the reader, *… › Takes* records the whole piece or one section (a bookmark or movement). Each take starts at the top of its section and remembers your page turns, so playback can turn the pages with you. It also keeps its tempo, date and length. Star the best take for each section, add notes, and compare your latest take with your best. Older recordings show up as whole-piece takes.
- **MIDI pedal page turning (opt-in).** In *Settings › Page Turning › MIDI pedals & controllers*, a sustain pedal turns forward and a soft pedal turns back, and *Learn* maps any other pedal, key or button. It uses the same double-turn guard as Bluetooth pedals. It needs Web MIDI (Chrome or Edge on Mac, Windows or Android; Safari on iPad doesn't offer it). The MIDI permission is only requested when you turn it on.

## [1.3.0] - 2026-12-10

### Added
- **Password-encrypted backups (optional).** *Backup & Restore › Back Up with a Password…* encrypts the whole backup on the device with AES-256-GCM, using a key derived from your password with PBKDF2-SHA-256 at 600,000 iterations. It works in 4 MB authenticated chunks, so large libraries don't need extra memory, and chunks can't be reordered, dropped or cut off unnoticed. Restoring an encrypted file asks for the password. A wrong password or a damaged file is refused cleanly and nothing is half-restored. Off unless you choose it; plain backups are unchanged.
- **README: an Accessibility row** in the features table (VoiceOver names, keyboard and switch access, the ? shortcuts sheet, AA contrast in both themes, every window size). The module and line counts are updated (32 modules, about 8,800 lines), and CI now checks them against the code.
- **Keyboard Shortcuts in the reader.** Press **?** (or choose *… › Keyboard Shortcuts*) to see every key: pedals, bookmarks, flags, metronome, setlist navigation and what Stage Lock allows.
- **Keyboard section in the user guide**: library navigation (Tab, Enter or Space, ⌘K, Escape), pedal keys, a table of the reader's single-key shortcuts, ink undo/redo, and what Stage Lock allows. CI checks that the table matches the keys the reader actually handles.

### Changed
- **A new look.** Clean neutral surfaces, system type throughout instead of serif headings, and one warm amber accent, in light and dark themes. There's a new app icon (a stand light over a pair of notes), and the demo video, highlights GIF and screenshots are refreshed. Every control is in the same place and works the same way.
- **freeScore is now Standlight:** *Your music, in its best light.* The new name is used everywhere: the app, the install name, the README, the docs, the demo page and the address (ananthsraman.github.io/standlight). Backups are now `.standlight` files. Your library and settings carry over untouched, and backups and Google Drive folders made before the rename still open and sync.
- The demo page shows just the video; the "What the video shows" list under it is removed. The captions in the video still describe each scene.
- A new test presses every reader shortcut listed in the user guide and checks its effect, including which keys Stage Lock lets through.

### Fixed
- **Older demo copies are cleaned up.** Rebuilding the Demo Tour used to leave earlier copies of its pieces behind, with markings that no longer lined up with the music. Now every earlier tour copy is removed and one fresh set is built, with its measured markings. Your own scores are never touched.
- **Invented placeholder pieces from early demos are removed for good**, including any copies sitting in Recently Deleted.
- **The real public-domain sample music is easy to find.** *Sample Music* is now always on the Home screen (it used to appear only in an empty library). Tapping it again opens *Library › Demo* instead of adding duplicates.

## [1.2.2] - 2026-12-10

### Fixed
- **Score Info opens for MusicXML scores.** Tapping a MusicXML score's title or *Info* did nothing (an error). This included the demo's *Minuet in G* and every transposed copy. Score Info now opens and notes "engraved from MusicXML (transposed up 2 semitones)".
- **Escape closes the nearest thing first, everywhere.** In the library, Escape with a menu open over a sheet (such as Score Info) closed the sheet and left the menu floating; it now closes the menu, then any tool panel, then the sheet.
- **Escape no longer closes the score from under an open menu or tool panel.** In the reader, Escape now closes an open menu first, then the frontmost metronome, tuner or other tool panel, then stops annotating, and only then closes the score.
- **Dark theme: selected chips, badges and the metronome's accented beat are readable again.** They used white text on the dark theme's light-blue accent (2.1:1); they now use the theme's dark accent text (8.5:1).
- **Light theme: sidebar headings and counts are a touch darker,** meeting the 4.5:1 contrast minimum (they were 4.4:1). A test now checks the theme colors in both themes.

### Changed
- A new test backs up a MusicXML score and its transposed copy, deletes both permanently, restores, and transposes again, checking that the original MusicXML file and the links between versions come back.
- A new test opens every non-destructive score menu action, reader menu entry and Score Info button for both a PDF and a MusicXML score and fails on any error, so a crash like the MusicXML Score Info one can't slip through again.

## [1.2.1] - 2026-12-10

### Fixed
- **Reader toolbar fits in Slide Over and on phones.** Under 400 px wide, *Display* and the *…* menu used to fall off the right edge. Now *Library*, *Flag page* and *Metronome* move into the *…* menu (Metronome is also under Audio tools), *Related* shows just its icon, and the setlist position (e.g. 1/6) stays visible.
- **Titles fit at every width, including Split View, Slide Over and Stage Manager.** The top bar gives the title or folder path its own row whenever it wouldn't fit, rather than cutting it to "Re…". *New Folder* and *Import Here* show as icons whenever the main area is under 1000 px wide (including landscape with the sidebar open). In Slide Over (320 px) only the current folder's name shows, and Back goes up a level. Section headers such as *Play All* wrap instead of running off the screen.
- **Keyboard and switch access.** Score cards, list rows, folder tiles, setlist rows and sidebar items could only be tapped. They can now be reached with Tab, are announced as buttons (score cards say their title and composer), and open with Enter or Space. Keyboard focus shows a clear ink-blue outline; taps don't.

## [1.2.0] - 2026-12-10

### Added
- **Sideways: two pages or one page fit to width.** Held upright the iPad shows one whole page; turned sideways it shows a two-page spread by default, or one page fit to width that turns in halves (*Display Options › Turned sideways*). It switches by itself on rotation, and the sideways choice never changes the upright view.
- **A real historical edition in the demo.** *Try a Demo Score* now includes Clementi's Sonatina Op. 36 No. 1 as a scan of G. Schirmer's printed edition (Sibley Music Library, via IMSLP), with a bookmark per movement, alongside the modern engravings. Credited in THIRD_PARTY_NOTICES.
- **Data format spec** ([docs/DATA_FORMAT.md](docs/DATA_FORMAT.md)): the `.freescore` backup file and every record in it (scores, bookmarks, setlists, Practice Spots, markings), with a compatibility promise. CI fails if the spec misses a backup key, setlist item type or marking type, and a test checks real backups against it.

### Changed
- **Demo media shows an upright iPad.** The demo video, poster, README highlights GIF and screenshots are re-recorded at 820 × 1180 in a portrait iPad frame, the way musicians use it on a stand. The demo page sizes the video to fit the screen, and the README shows the four screenshots in one row.
- **Upright iPad top bar.** Below 900 px wide (an iPad held upright), *New Folder* and *Import Here* show just their icons (names kept as tooltips and for VoiceOver), so folder names no longer get cut to "Re…".
- **Phone layout.** On narrow screens the title or folder path gets its own row, with the buttons and search below, so nothing overlaps. Deep folder paths show as *Files / … / parent / folder* (on phones, *… / parent / folder*); tap "…" for the levels in between. The current folder's name shortens last, after the search box.
- **Folders up front.** The demo tour keeps its music in nested folders (*Demo Tour › Etudes*, *Demo Tour › Repertoire › Minuet in G*; existing tour libraries are moved in place) and opens with the folder tree. The README, user guide and lesson kit lead with real nested folders and imports that keep their structure.
- Folder tiles use a plain ink-blue folder icon unless you give the folder a color.
- User-facing text now uses US spelling throughout (practice/practiced, color, license, catalog, organization). Stored data and backups are unchanged.

### Fixed
- VoiceOver: every stamp button now has a spoken name ("Valves 1 and 3", "Double tongue (T-K)", "Harmon mute"), and the page slider, metronome tempo, tuner pitch and note names, drone sound, scroll speed and playback position controls are labeled.
- Libraries that tried an early demo still held its placeholder pieces (for example *Flexibility & Tonguing Studies* and *Morning Fanfare*), with markings that no longer matched anything. They are moved to Recently Deleted once, with Undo; nothing else is touched.
- Thumbnails of dense pages (the reader's page strip, library cards, menus) showed staves as solid black bars. Pages are now rendered large and shrunk smoothly, at Retina size. Existing thumbnails are rebuilt quietly in the background.
- Counts read correctly in the singular: "1 score", "1 item", "1 folder" (they said "1 scores").

## [1.1.0] - 2026-12-10

### Changed
- **Classic look.** A light, warm paper theme by default (Dark and Match iPad remain in Settings), one ink-blue accent, a serif for score titles and headings, a plainer sidebar, and sentence-case headings. Home is calmer: setlists and pinned items are plain lists, and the tools are a single row. Practice Spots are marked in red pencil. Emoji and celebratory messages are gone from the interface.
- **Demo leads with PDF reading.** The tour, the demo video, the README highlights GIF and the demo page now start with page turns, Stage Lock, markings, per-section tempos and Practice Spots. MusicXML transposition is one short scene near the end, and Find Music lists the PDF libraries first, with OpenScore's MusicXML as a bonus.
- The demo video, poster and GIF are shown inside an iPad frame; the intro and outro cards are plain, without gradients.
- The tour's practice setlist plays the two Arban bookmarks before the MusicXML part (existing tour libraries are updated in place), and the drone step uses the Arban book's key.

### Fixed
- MusicXML songs, piano music and quartets (for example from OpenScore) are now engraved at a print size that suits their number of staves. Schubert's *Die Forelle* now fills 4 pages instead of 16.
- The built-in IMSLP search failed in every browser: the app's security policy (correctly) blocks IMSLP's script. IMSLP searches and *Look up on IMSLP* now open IMSLP's own site.

### Added
- **Find Music**: one search across OpenScore, Mutopia, IMSLP and CPDL, with a library picker (remembered). Every result shows licence and edition. One-tap import only for CC0 OpenScore MusicXML; Mutopia, IMSLP and CPDL open their own sites.
- **Duplicate check on import**: importing a PDF you already have asks *Keep both*, *Merge* (one score shown in both folders) or *Skip*, with an option to apply it to the rest of the import. Nothing is shown when there's no match.
- **Notes** on scores and setlists: plain dated notes in Score Info and a setlist's Info & Notes, saved straight away and included in backups and syncs (not in shared hubs).
- **Record and compare in Practice Spots**: record a take inside a spot, play the latest, or compare it with an earlier one. Takes keep their tempo, stay on the device, and are included in backups and syncs.
- **Rehearsal-mark jumps**: tap each printed letter once (score menu › Rehearsal Marks), then *Go to* › letter F. Works from inside a bookmark, links can land on a letter, and there's a *Go back* banner. Nothing appears until you set marks up.
- **Next-page preview**, off by default. In single-page view, a strip under the page shows the first line of the next page, skipping the blank top margin. Turn it on in Settings › Page Turning or the reader's display options.
- **Performance mode for setlists**, off by default. Start it with **Perform** on a setlist, from the reader's display options, or in Settings › Page Turning. It turns on Stage Lock, keeps the screen awake, hides messages and Practice Spot boxes, and shows a quiet "Next: …" hint on the last page of each piece. Press and hold the page to unlock.

## [1.0.2] - 2026-12-09

### Changed
- All demo music is now real public-domain repertoire from the Mutopia Project, credited in THIRD_PARTY_NOTICES.md:
  - Demo library: Bach's *Brandenburg Concerto No. 2* (full score linked to its trumpet part), *Cello Suite No. 1* and *Prelude in C*, and Tallis's *O nata lux*.
  - Demo Tour: the *Minuet in G*, BWV Anh. 114, and Arban's *First Studies*.
  - The pieces written for the project and the note-generating demo engraver are gone.
  - Screenshots, demo video and GIF re-recorded.
- The backup reminder is now off by default. You can still turn it on in Settings.

### Fixed
- Demo markings now land on the music. The video's pencil circle used fixed screen pixels and circled blank paper. It is now placed from the page itself, and the tour's circle, note and Practice Spot are measured against the printed staves. A test checks this.

### Added
- `scripts/check_demo_kit.py` (in CI) fails the build if a file in `app/demo-kit/` isn't credited as public domain.

## [1.0.1] - 2026-12-09

### Added
- A 90-second captioned demo video, published at [demo.html](https://ananthsraman.github.io/freescore/demo.html), and a highlights GIF in the README.
- `scripts/make_demo_media.py`, which records both from the built-in tour in a fresh browser profile. It needs no ffmpeg: Chrome encodes the MP4 itself.

### Fixed
- Demo tour: moving on from the "Linked versions" step left the Related menu's invisible backdrop in place, so the next tap did nothing.

## [1.0.0] - 2026-12-09

First public release.

### Added
- Offline-first PWA reader: two-up, half-page and continuous layouts; pedals with a double-turn guard; Stage Lock.
- Annotations with live low-latency ink, layers, about 160 stamps including a winds & brass set.
- Library with real folder paths, aliases, smart setlists, duplicate finder, IMSLP search, forScore migration.
- Practice tools: Practice Spots tempo ladder, per-movement metronome tempos, drone, tuner, recorder, practice log.
- MusicXML import and one-tap transposition; guided conversion for PDFs and scans.
- Backups that include every PDF, restore points, two-way device sync, and Shared Hubs from Google Drive, Dropbox and OneDrive.
- Security hardening: Content Security Policy, safe link handling, sanitised hub data, PKCE OAuth with memory-only tokens.
- A browser test suite with 48 tests, run headlessly in CI; GitHub Pages deployment.
