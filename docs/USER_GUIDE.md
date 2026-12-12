# Standlight user guide

A free sheet-music reader, organizer and practice studio for iPad. It installs to your Home Screen like a normal app and works fully offline.

Standlight is a Progressive Web App (PWA): plain HTML/CSS/JavaScript with no build step and no server. Your library lives on the iPad (in IndexedDB) and never leaves it unless you back it up, share it, or publish a hub.

---

## 1. Install it on your iPad (iPadOS 16.4 or newer)

1. Open **https://ananthsraman.github.io/standlight/** in **Safari**.
2. Tap **Share › Add to Home Screen › Add**.
3. Launch Standlight from the Home Screen icon. It runs full-screen, works offline and keeps its storage. Settings › Storage shows "Persistent" once the iPad has agreed to protect it.

It also runs in any modern browser on a Mac, PC, Android tablet or phone.

> **Updates** arrive automatically: when you're online the app fetches the newest version and tells you when to reload.

### Running your own copy
Standlight is a static site, so any HTTPS host works: fork the repository and turn on GitHub Pages, or drag the `app/` folder onto Netlify Drop. To try it locally, run `python3 app/serve.py` and open http://localhost:8765. iPad installation and offline use need HTTPS.

---

## 2. Switching from forScore

Standlight reads as much of forScore's data as it can. forScore's backup format is not documented, so do one or more of the following:

| What you want to keep | Do this in forScore | Then in Standlight |
|---|---|---|
| **Everything (best effort)** | Tools › Backup › create a backup (`.4sb`) or archive (`.4sc`), then save it to Files | Import › Switch from forScore, then pick the file. Standlight unpacks the PDFs and recovers titles, composers, genres, tags, ratings, setlists and bookmarks where it can. |
| **Setlists** | Share a setlist › "forScore setlist" (`.4ss`) | Import it. Scores are matched by title or filename. |
| **Metadata** | Tools › Export metadata (CSV) | Backup & Restore › Import Metadata (CSV) |
| **Annotations** | Share › Flatten annotations (PDF) | Import the flattened PDFs |
| **Just the PDFs** | Select all › Share › Save to Files (a folder) | Import › choose the folder, or a zip of it |

---

## 3. Organizing: folders + setlists + hubs

* **Real folders, like the Files app.** Folders can hold folders, as deep as you like; every score has a path such as `Violin/Etudes/Kreutzer`. Import a whole folder, a `.zip`, a Google Drive folder or a Shared Hub and its folder structure is kept. Drag scores onto folders in the sidebar to move them, and open a folder's arrow in the sidebar to see what's inside.
* **One file, many places.** *Also show in…* (aliases) puts a score in several folders without copying it. For example, the same Bach suite can sit in `Cello/Bach` and `Auditions/2027`.
* **Browse by** composer, genre, tag, key, status (Learning → Polishing → Performance-ready → Performed) and color labels.
* **Organize Into Subfolders…** (folder menu, or *Organize…* on Files) sorts a flat pile of scores into subfolders by composer ("Bach, Johann Sebastian"), genre, key, status or A–Z. It takes a safety snapshot first, so it can be undone.
* **Setlists** hold scores, *bookmarks* (a single etude inside a big book), placeholders ("Encore TBD") and **live folders**, which stay in sync as the folder changes. **Smart setlists** fill themselves from rules, e.g. *composer is Bach and status is Polishing*. Setlists can live inside folders. Any folder can be played as a setlist.
* **Notes**: plain, dated notes on any score (*Score Info › Notes*) or setlist (the *Notes* button on a setlist, or *More › Info & Notes*). For example "breathe after bar 12" or "tune before the Bach". Notes save as soon as you add them, newest first. You can edit or delete them. They go into backups and syncs, but not into shared hubs. A note imported from forScore or a spreadsheet shows as *Undated*.
* **Pinned** items are one-tap shortcuts in the sidebar and on Home: a folder, setlist, smart list, score, bookmark or search.
* **Look**: Standlight uses a light, paper-colored theme by default. *Settings › App theme* switches to Dark, or to *Match system* to follow the system.
* **Shared Hubs** auto-sync with a group. One person shares a folder (a **Google Drive, Dropbox or OneDrive** shared folder, or a `hub.json` on any web host), and everyone else subscribes by pasting the folder link. When the leader adds, replaces or removes parts, everyone's copy updates. Subfolders become folders, replaced PDFs update in place **with each player's own markings kept**, removed ones go to Recently Deleted, and anything you deleted yourself stays deleted.
  * **Dropbox / OneDrive** need a free one-time key (Settings › Dropbox & OneDrive › *How do I get this?*, about 5 minutes) and a sign-in. Sign-in is browser-only (OAuth with PKCE: no server, no secret). The access token lives only in memory and is never saved, so after the app restarts, the next manual **Sync** asks you to sign in again. Background refreshes skip those hubs until then. Standlight only reads from them and only talks to Dropbox's and Microsoft's own servers.
  * iCloud shared folders aren't supported: Apple offers no web access to them. For one-off imports, use *Import › Files › iCloud Drive*.

### Hosting a hub yourself (hub.json)
The easiest route is to long-press a folder, choose **Share as Hub…**, and publish it to Google Drive. To host on GitHub Pages, Netlify or any static site instead, upload your PDFs next to a `hub.json` like this:
```json
{
  "name": "Youth Orchestra Violins",
  "notes": "Spring concert music. Bowings by Ms. K.",
  "items": [
    { "path": "Etudes", "title": "Kayser Etude No.1", "composers": ["Kayser"], "file": "Etudes/Kayser1.pdf", "version": "1" },
    { "path": "", "title": "Symphony No. 1 - Violin I", "composers": ["Beethoven"], "file": "Symphony.pdf", "version": "2" }
  ],
  "setlists": [{ "title": "Spring Concert", "items": ["Symphony.pdf", "Etudes/Kayser1.pdf", "Encore TBD"] }]
}
```
Members subscribe with the URL of `hub.json`. To push a corrected part, replace the PDF and **bump its `version`**. Remove an item to retire it; members' copies go to Recently Deleted. Each member's markings are kept on their own copy.

## 4. Reading
* **Picks up where you left off.** Reopen the app and you're back on the same score and page, at the same place in a setlist, or on the library page you were browsing if no score was open. Close a score yourself and the next launch starts in the library.
* **Import without leaving the score.** In the reader, the Library button (top left) and the Tools menu (⋯) both have *Import Music…*, and so does *Jump To*. The same import options as on Home appear over the music. The new score opens straight away, and the one you were reading stays under Recent in the Library menu. Picking several files opens the first; the rest go to the Library.
* Tap the right or left side to turn pages, or swipe. Bluetooth pedals work out of the box (arrow keys, Page Up/Down, Space), and you can *Learn* any other pedal key in Settings.
* **Face gestures** (opt-in, Settings › Page Turning › *Face gestures*): hands-free turns with the front camera. *Wink* turns forward with a right wink and back with a left wink; ordinary blinks (both eyes) don't count. *Head turn* turns forward when you turn your head to the right and back to the left. Gestures count once held for about a sixth of a second, and the next one counts after your face returns to neutral. When a score opens, the first second calibrates to your face. A label in the reader shows when the camera is on: looking for your face, watching for gestures, or no face in view. The face is read on the device by a built-in model (TensorFlow.js with MediaPipe Face Mesh). Camera frames are not shown, stored or sent, and the camera is on only while a score is open, or Settings › *Try face gestures* is showing, and Standlight is in front. *Try face gestures* shows Forward or Back for each gesture it sees and counts them, without turning pages; closing it turns the camera off. The model (about 3 MB) downloads the first time this is used and then works offline. Lighting, glasses and the angle of the iPad affect how reliably gestures are seen.
* **MIDI pedals and controllers** (opt-in, Settings › Page Turning › *MIDI pedals & controllers*): a sustain pedal turns forward and a soft pedal turns back, and *Learn* takes any other pedal, key or button. The double-turn guard applies here too. This needs a browser with Web MIDI: Chrome or Edge on Mac, Windows or Android. Safari on iPad doesn't offer it; Bluetooth pedals work there.
* **Upright or sideways.** Held upright, the iPad shows one whole page. Turned sideways, it shows two pages side by side, or, if you prefer (*Display Options › Turned sideways › One page, fit width*), one page across the full width that turns in halves: top half, then bottom half. The layout switches by itself when you rotate, and your upright view isn't affected by the sideways choice.
* **Half-page turns** and **continuous vertical scrolling**.
* **Next-page preview** (off unless you turn it on, in Settings › Page Turning or the reader's display options): when one page is shown at a time, a strip under it shows the first line of the next page, so you can read ahead before turning. Blank top margins are skipped, and markings show in the strip too.
* **Fast seeking**: a thumbnail strip, a scrubber with page preview, and Go to page (`G`).
* **Rehearsal marks** (nothing shows until you set them up): in the score menu, choose *Rehearsal Marks* and tap each printed letter. They're named A, B, C… in order, and you can rename any, e.g. to *12* or *Coda*. Then press `G` (or *Go to*) and tap a letter or type "F" or "letter F". The spot flashes and a *Go back* banner appears. From inside a bookmark, a jump to a letter outside it opens the whole book. A link can also land on a letter (*Links › Land on a letter…*). Marks stay with their page if you rearrange pages.
* Crop margins (auto or manual, non-destructive), rotate, reorder, duplicate, delete and insert blank or manuscript pages.
* **Links** jump from a repeat sign to its target with a "return" banner. **Buttons** do actions on a page: change the metronome tempo, start a track, open another score, and more.
* **Duplicate check on import**: if a PDF you import is the same file as one already in your library, Standlight names the score you have and lets you choose. *Keep both* adds a separate copy. *Merge* adds nothing new, and the score you have also shows in the folder you imported into. *Skip* leaves the file out. With several duplicates you can apply one choice to the rest of that import. When nothing matches, you won't see anything.
* **Find Duplicates** (All Scores, or Settings › Storage): identical files are merged into one score that still shows up in every folder the copies were in. Bookmarks, setlist entries, tags and practice history move onto it, and the extra copies go to Recently Deleted. Scores with the same title but a different file (other editions) are listed for you to review.
* **Related scores**: link a part to its full score or piano reduction (Score Info › Related). A *Related* button then appears while reading, and switching lands on the same movement (matching bookmark) or the same point in the piece.
* **MusicXML** (`.musicxml`, `.mxl`, from MuseScore, Finale, Sibelius or Dorico) is engraved into normal pages you can mark up. The original is kept, so **Transpose for…** (score menu) re-engraves a copy for B♭, E♭ or F instruments, or by any number of semitones. The copy is linked to the original as a Related score. **PDFs and scans** can be transposed too, after a one-time conversion: *Transpose for…* on a PDF walks you through reading it into MusicXML with a music-recognition app (PlayScore on the iPad itself, or MuseScore or Audiveris on a computer). It then links the result to the scan and opens the transpose options. If something can't be done (the file is still a PDF, has no notes, is percussion only, or the transposition is beyond two octaves), it says why.
* **Pedal double-turn guard** (Settings › Page Turning): a bouncy pedal or a held key can't skip two pages.
* **Performance mode** (off unless you choose it): tap **Perform** on a setlist, or switch it on in the reader's display options or Settings › Page Turning. While it's on:
  * Stage Lock is on, so taps, swipes and pedals still turn pages but nothing else happens.
  * The screen stays awake.
  * No messages or Practice Spot boxes appear over the music.
  * On the last page of each piece, a small corner hint shows what's next (for example "Next: Intermission → Prelude in C").
  * Press and hold the page to unlock it for 30 seconds. Your own Stage Lock and Keep Awake settings aren't changed.
* **Bookmarks don't trap you**: outside a setlist, turning past a bookmark's last page carries on into the rest of the book.
* Page color: white, sepia, dimmed, night (inverted), high contrast.
* **Autoturn**: turn pages from the metronome (beats per page) or from a recorded turn timeline that replays with an audio track. There's also a smooth autoscroll teleprompter.

### Keyboard

With an iPad keyboard, a Bluetooth page turner or Full Keyboard Access:

* **In the library**, Tab moves between buttons, folders, scores and sidebar items, and Enter or Space opens the one with the blue outline. ⌘K jumps to Search. Escape closes the nearest menu, tool panel or sheet.
* **Menus and sheets**: a menu opened from the keyboard starts on its first item; ↑ ↓ Home End move, Enter picks, Escape closes it and goes back to its button. In a sheet, Tab stays inside it and Escape closes it, also from a search box.
* **In the reader**, pedal keys turn pages (→ ↓ Page Down Space forward; ← ↑ Page Up back; *Learn* others in Settings › Page Turning). These single keys do the rest:

<!-- reader-keys: kept in sync with viewer.js by scripts/check_keyboard_docs.py -->
| Key | Does |
|---|---|
| Home / End | First / last page |
| B | Bookmark this page |
| F | Flag this page |
| A | Annotate (Escape stops) |
| M | Start or stop the metronome |
| T | Tuner |
| G | Go to page… |
| O | Page overview |
| D | Display options |
| N / P | Next / previous piece in a setlist |
| S | Continuous scrolling on or off |
| H | Half-page turns on or off |
| J | Jump to another score (recent scores first) |
| I | Import music |
| Escape | Close the nearest menu or tool panel, then stop annotating, then close the score |
| ? | Show these shortcuts (also *… › Keyboard Shortcuts*) |
<!-- /reader-keys -->

  ⌘Z and ⇧⌘Z undo and redo ink. With Stage Lock on, only page turns, Home, End, N, P and M work, so a stray key can't open anything mid-performance.

**With VoiceOver**, each page turn is spoken, for example "Page 3 of 6, Courante" when a bookmark starts there. The page strip and *All pages* list every page as a button named by number, bookmark and flag. **With Reduce Motion** (*Settings › Accessibility › Motion*), page turns, sheets and the sidebar appear without sliding or zooming.

## 5. Annotating
Writing on a page with an Apple Pencil opens the pen tools and draws right away; the pen button (or the A key) opens them for a finger, mouse or trackpad. Fingers draw until a Pencil is used; after that, the Pencil draws and fingers turn pages (*Settings › Annotation* changes either). The **Eraser** removes your markings and never the printed music (a stylus's eraser end, where it has one, erases too); **Whiteout** is different: it paints white over the printed music, for covering a wrong note or a cut. Pressure-sensitive pens and highlighter, whiteout, eraser, shapes, text, a ruler, layers and undo/redo. With **Select**, draw a loop around markings (a lasso) or drag a box; the selection can be moved, resized with its corner handle, recolored, copied, duplicated, deleted or turned into a stamp. About 160 stamps cover fingering, **winds & brass** (stacked valve fingerings, mutes, T-K tonguing, doits, falls, shakes), bowing, articulation, dynamics, accidentals, navigation, reminders (such as 👓 eyeglasses), rehearsal marks and piano pedaling. You can turn any drawing into your own stamp. While you annotate, **the page moves out of the toolbar's way** (top, bottom or floating: More › Toolbar Position), and every stroke is saved the moment you lift the pen, and again if you switch apps. Copy markings from one page to another. Export with or without annotations.

## 6. Practice tools (they float over the music)
* **Metronome**: per-beat accents (tap a beat to cycle loud, normal, soft or silent), subdivisions, swing, sounds, see/hear/both, flashing border, left or right audio channel, count-in, **speed trainer** (+N BPM every N bars), **gap trainer** (silent bars to test your inner pulse), random mute, polyrhythms, tap tempo. It loads each score's saved tempo and time signature, and **each movement's own tempo**: give a bookmark a BPM, and the metronome follows as you turn into that movement.
* **Tuner**: precise detection with a pitch-history trace, transposing-instrument display, adjustable A4, and an intonation readout against the drone in **just intonation**, so you can tune thirds the way string players and singers do.
* **Drone**: several timbres, with optional fifth, octave and major or minor third. One tap plays the score's key.
* **Takes** (reader › *… › Takes*): record the whole piece or one section (any bookmark or movement). A take starts at the top of its section and remembers which page you were on when, so with *Pages follow playback* the reader turns pages as it plays. Each take keeps its date, length and metronome tempo. Star the best take per section, add a note, rename it, and **Compare** plays your latest take, then your best. Takes go into backups and sync.
* **Piano / pitch pipe**, **recorder** (from Home; in the reader it opens Takes), **audio tracks** with speed control, pitch kept, A–B loop and page-turn replay, a **practice timer**, and a **reference video** panel.
* **Practice Spots**: box a hard passage, give it a start and goal tempo, then tap ✓ Clean or ✗ Missed after each try. Three clean in a row shows the next tempo on the ladder. Five clean at the goal tempo marks it mastered. **Takes**: tap *Record take* in a spot's panel to record yourself playing it. *Latest* plays your most recent take, and *Compare* plays the latest and then an earlier take you pick, so you can hear the difference. Each take remembers its tempo. Takes stay on the device with the spot and are included in backups and syncs. Delete them from *More*. Nothing records until you tap Record. **Random Spot** jumps to an unmastered spot anywhere in your library, favouring ones you haven't touched lately.
* **Dashboard**: time today, this week and all time; streaks; a 6-month heatmap; most-practiced pieces; repertoire by status; pieces not played in 3+ weeks; goals with progress rings; and a weekly report to share with a teacher.
* **Journal** (sidebar › *Practice › Journal*, or reader › *… › Journal Entry*): dated entries you type, write by hand with an Apple Pencil, stylus or finger, or both. The *Eraser* removes whole strokes (so does a stylus's eraser button), and *Undo* brings erased strokes back. Once an Apple Pencil or other stylus has been used on an entry, a hand resting on the screen doesn't draw, and a finger scrolls. Link an entry to one or more pieces, the reader's *Journal Entry* panel lists that piece's earlier entries, and *Score Info › Journal* lists them all. Entries save as you type or lift the pen, show up in *Search everything*, and are included in backups, syncs and restore points. The share button on an entry sends its text (and handwriting as a picture) to Messages, Mail or anywhere else; *Export* on the Journal page saves every entry, or one piece's entries, as a single web page that opens in any browser and prints to PDF. Nothing asks you to write.

## 7. Finding music
* **Find Music** (sidebar) searches free sheet-music libraries. PDF libraries are listed first. Pick *All libraries* or one library; Standlight remembers your last choice. Every result shows its library, license and edition.
  * **Mutopia**: searched in the app, with each piece's license read from its LilyPond file. *Open site* opens the piece's folder on mutopiaproject.org, where you download the PDF.
  * **IMSLP** and **CPDL** don't let web apps read their catalogs, so *Open* runs your search on their own sites. Licenses vary by edition there: check them before you download.
  * **OpenScore** (Lieder and String Quartets), a bonus: MusicXML files under CC0. *Import* brings one in with a single tap, into `OpenScore/<composer>`, with the source link and license saved as a note.
  * Only clearly Public Domain or CC0 files download inside the app, and only from the library's own host. Everything else opens the library's site. Downloaded a file? *Import a downloaded file…* is at the bottom of the screen.
* **Look up on IMSLP** (in any score's Info) opens an IMSLP search for that score's title and composer.
* **Web**: shortcuts to free music libraries, plus "import from link".
* **Google Drive**: the *Files › Google Drive* option works in every import or backup sheet with no setup. For full-Drive browsing, importing whole folder trees with their paths, backing up directly to Drive and publishing hubs, set up a free Client ID (Settings › Google Drive › How do I get these?).

## 8. Backups
* **Back Up Now** makes one `.standlight` file containing every score, annotation, setlist, bookmark, recording and setting. Choose *Save to Files* and pick iCloud Drive, Google Drive, Dropbox or **a USB stick plugged into the iPad**. It can also go straight to Google Drive.
* **Back Up with a Password** (optional) makes the same file but encrypts it on the iPad first (AES-256), so a copy in a cloud folder or on a USB stick can't be opened without the password. Restoring asks for it. There is no way to recover a forgotten password.
* **Restore** can sync, merge with, or replace the current library.
* **Sync between devices** (iPad ⇄ iPhone ⇄ laptop): *Backup › Sync Now with Google Drive* does a two-way sync, transferring only changed files. Without Google, back up on one device and choose *Restore › Sync* on the other. Each item keeps its newest edit, deletions carry over, and **a restore point is saved before every sync**, so any sync can be undone.
* **Automatic daily safety snapshots** of your organization (the last 10 are kept), so a mass mistake can be undone.
* Export the library as plain folders of PDFs (`.zip`) or as CSV metadata.
* Backup reminders.

## 9. Showing it to someone
*Home › Demo Tour* is a guided tour of the main features on real public-domain music: your library's folders, page turns and Stage Lock, markings and brass stamps, per-section tempos, Practice Spots, Takes, the drone and tuner, the practice log, Find Music, backup and sync, MusicXML transposition and Shared Hubs. Each step sets itself up; you read the card and tap **Next**. It works offline once the app has been opened.

*Home › Sample Music* (always on the Home screen) adds a small library to explore, in *Library › Demo*: Bach's *Brandenburg Concerto No. 2* (full score linked to its trumpet part), his *Cello Suite No. 1* and *Prelude in C*, Clementi's *Sonatina* Op. 36 No. 1 as a scan of a real Schirmer printed edition, Arban's *First Studies* Nos. 1–14 as a scan of Carl Fischer's 1893 edition, and Tallis's *O nata lux*, plus a recital setlist. The tour uses Arban's *First Studies* and the *Minuet in G*. All of it is real public-domain music, from the Mutopia Project and, for the Clementi, IMSLP; the sources are listed in `THIRD_PARTY_NOTICES.md`.

## 10. Privacy & security
* No account, no ads, no analytics or tracking. Your library lives in the browser storage on each device. Nothing is uploaded unless you back up, sync with your own Google Drive, or share.
* A strict Content Security Policy: no inline or remotely injected scripts, no plugins, and no referrer sent to other sites. Outside links open only as normal web addresses (never `javascript:` links), in a tab that can't reach back into Standlight. Shared-hub listings from other people are checked and trimmed before use.
* Google sign-in tokens are kept in memory only, never saved.
* Face gestures (off unless turned on) use the front camera only while a score is open or *Try face gestures* is showing. Faces are read on the device; camera frames are not shown, stored or sent.
* **Why there's no built-in music recognition:** we tested the best open-source engine (oemer) on clean, computer-engraved trumpet parts. It got only about 22–64% of notes fully right, took minutes per page, and needed a 110 MB download. Dedicated apps do this far better, so *Transpose for…* hands off to them instead.

## 11. Tests
Open `/tests.html` on the same server (or run `python scripts/run_browser_tests.py`). 132 automated checks run in a separate, throwaway database covering import, forScore parsing, MusicXML, search, setlists, duplicates, every reader layout, pedals, Stage Lock, pen strokes, backup and restore, sync rules, the demo tour and its public-domain content, PDF-to-MusicXML conversion, privacy (no outside requests) and security (code injection, unsafe links, hostile hub listings, the CSP, Dropbox/OneDrive hubs against simulated Dropbox and Microsoft responses: sync rules, allowed hosts, sign-in checks and tokens never saved), and big-library speed. Your real library is never touched.
