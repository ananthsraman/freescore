# Standlight data format

This page describes the `.standlight` backup file and the records inside it: scores, bookmarks, setlists, markings and the rest. Any program that wants to read or write a Standlight library needs exactly this, a future native iPad app included.

The names listed in [`app/js/format.js`](../app/js/format.js) are checked against this page in CI (`scripts/check_data_format.py`), and the browser tests check that real backups use only those names.

## Conventions

- **IDs** are short random strings with a prefix: `s_` score, `f_` file, `b_` bookmark, `l_` setlist, `h_` hub, `g_` goal, `x_` practice session, `n_` note.
- **Times** are milliseconds since 1970 (JavaScript `Date.now()`). `0` means "never" or "not set".
- **Positions on a page** are fractions of the page: `x` and `y` run from 0 to 1, measured from the top-left of the page as displayed after its crop. They do not depend on screen size or zoom. Lengths such as pen width (`w`) and text size (`s`) are fractions of the page width.
- **Folder paths** use `/` with no leading or trailing slash, e.g. `Violin/Etudes/Kreutzer`. The empty string is the top level.
- Readers should **ignore fields they don't know** and keep them when re-saving, so newer and older versions can share a backup.

## The backup file

A `.standlight` file is a zip archive containing:

| Entry | Content |
|---|---|
| `standlight.json` | The manifest: every record below, as JSON (UTF-8). |
| `files/<fileId>` | The bytes of one stored file: a score's PDF, an audio track, a recording or a Practice Spot take. No extension; the type follows from the record that points to it. |

### Encrypted backups

A backup saved with a password is the same zip, encrypted in chunks so large libraries don't need to fit in memory at once. Readers recognize it by its first 7 bytes:

| Bytes | Content |
|---|---|
| 0–6 | ASCII `FSENC1` followed by a newline (`0x0A`) |
| 7–22 | PBKDF2 salt (16 random bytes) |
| 23–34 | Base AES-GCM IV (12 random bytes) |
| 35–38 | Chunk size *C* in bytes, unsigned 32-bit big-endian (Standlight writes 4 MiB) |
| 39– | The zip split into chunks of *C* bytes (the last may be shorter), each stored as AES-256-GCM ciphertext followed by its 16-byte tag |

- **Key:** PBKDF2-HMAC-SHA-256 over the UTF-8 password, 600,000 iterations, 256-bit output.
- **Chunk *i*** (from 0) uses the base IV with its last 4 bytes XORed with *i* (big-endian), and authenticates 5 bytes of additional data: *i* as an unsigned 32-bit big-endian integer, then `1` if it is the last chunk or `0` if not.
- So each stored chunk is *C* + 16 bytes except the last, chunks can't be reordered or dropped, and a file cut off at a chunk boundary fails because its new last chunk wasn't sealed as last.
- Any failed tag check means the password is wrong or the file is damaged. Nothing should be restored in that case.

Backups made before the app was renamed have the older extension, manifest name and format string. Readers should accept them too; the contents are otherwise identical.

### `standlight.json`

| Key | Type | Meaning |
|---|---|---|
| `format` | string | Always `"standlight-backup"`. Reject the file if it differs. |
| `version` | number | Format version, currently `1`. It changes only if older readers would misread the file. |
| `created` | time | When the backup was made. |
| `title` | string | A label, e.g. "Standlight Backup". |
| `tombstones` | object | Deletions, for sync: `"<store>:<key>": time deleted`, e.g. `"scores:s_ab12": 1765400000000`. Kept 180 days. Empty in partial exports. |
| `scores` | array | [Score records](#scores), including ones in Recently Deleted (`deletedAt` set). |
| `bookmarks` | array | [Bookmarks](#bookmarks). |
| `setlists` | array | [Setlists](#setlists). |
| `folders` | array | [Folder records](#folders), only for folders with a color or note, or empty folders. |
| `hubs` | array | [Shared Hub subscriptions](#hubs). |
| `goals` | array | [Practice goals](#goals-and-sessions). |
| `journal` | array | [Journal entries](#journal). Backups made before 1.5 have none. |
| `sessions` | array | [Practice log](#goals-and-sessions). |
| `annotations` | array | [Markings, one record per page](#annotations). |
| `settings` | array | `{key, value}` pairs. Private keys for cloud services are never included. |

## Scores

One record per piece of music. The PDF is `files/<fileId>`.

| Field | Meaning |
|---|---|
| `id`, `fileId` | The score's ID and its PDF's file ID. |
| `title`, `composers[]`, `genres[]`, `tags[]`, `labels[]` | Library metadata. `labels` are color label names. |
| `key`, `bpm`, `timeSig`, `rating`, `difficulty`, `duration`, `reference`, `status` | More metadata. `status` is `""`, `learning`, `polishing`, `ready` or `performed`. |
| `path`, `aliases[]` | The folder the score lives in, and other folders it also appears in without being copied. |
| `pageCount` | Pages in the PDF. |
| `pages[]` | Display order: `{uid, src, rot, blank?}`. `uid` is the page's permanent ID (markings attach to it), `src` the 0-based page in the PDF (`-1` for an inserted blank page), `rot` a rotation in degrees. `null` until first opened, meaning the PDF's own order. |
| `pageOffset` | Added to page numbers shown to the user, to match printed numbering. |
| `crop` | `{<page uid>: {x, y, w, h}}`, fractions of the original page. |
| `margin` | Extra uniform zoom, 0 to 0.2. |
| `layers[]` | `{id, name, visible}`. Markings name their layer in `l`. |
| `links[]` | Jump links: `{id, from, to}` between two page positions, e.g. D.S. to the segno. |
| `buttons[]` | Tap buttons on a page: `{id, uid, x, y, action, label}`. |
| `flags[]` | Flagged pages: `{uid, at}`. |
| `audio[]` | `{id, fileId, name, kind: "track" or "recording", speed, pitch, loop}`. Recordings (takes) can also have `at` (time recorded), `dur` (seconds), `section: {id, title}` (`id` is a bookmark id, or `"whole"` for the whole piece), `pages` (a list of `[seconds, pageIndex]` pairs: which page was showing from when), `bpm` (the metronome tempo, if it was running), `best` (the starred take for its section) and `note`. |
| `spots[]` | [Practice Spots](#practice-spots). |
| `noteLog[]` | Dated notes: `{id, at, text}`. `notes` holds an older single free-text note. |
| `beatsPerPage`, `turnTimes` | Automatic page-turn timing for the metronome and audio. |
| `favorite`, `lastPage`, `playCount`, `addedAt`, `openedAt`, `updatedAt`, `deletedAt` | State and history. `updatedAt` decides which copy wins in a sync. |
| `hub` | `{hubId, remote}` when the score comes from a Shared Hub. |
| `source` | Where it came from. For MusicXML imports: `{kind: "musicxml", fileId, semis}`, the original MusicXML file and the transposition used. |
| `related[]` | IDs of linked versions (e.g. full score and part). |
| `thumb`, `thumbV`, `text` | A JPEG data-URL thumbnail, its version, and text extracted for search. Rebuildable; readers may ignore them. |

### Practice Spots

`{id, uid, x, y, w, h, title, bpm, start, goal, step, createdAt, lastAt, mastered, reps[], takes[]}`

- `uid, x, y, w, h`: the boxed passage on one page.
- `bpm`: the current tempo step; `start`, `goal` and `step` define the ladder.
- `reps[]`: `{at, ok, bpm}`, one per attempt.
- `takes[]`: recorded takes, `{id, fileId, at, bpm, dur}`. The audio is `files/<fileId>`.

## Bookmarks

`{id, scoreId, title, start, end, bpm?, createdAt}`: a named range of pages inside a score, with optional metadata like a score's. `start` and `end` are 1-based positions in the score's page order.

## Setlists

`{id, title, folder, items[], smart, sort, date?, noteLog[], createdAt}`

`items[]` entries have a `type`:

| `type` | Fields | Meaning |
|---|---|---|
| `score` | `id` | A whole score. |
| `bookmark` | `id` | One bookmarked section of a score. |
| `placeholder` | `title` | A reminder with no music yet ("Encore TBD"). |
| `folder` | `id` (a folder path), `recursive` | A live folder: whatever is in it when played. |

`smart` is `null` for a normal setlist, or a set of rules for one that fills itself.

## Folders

`{path, color?, note?}`. Folders also exist implicitly as the `path` and `aliases` of scores.

## Hubs

`{id, url, kind, name, items, lastSync, auto, createdAt}`. `kind` is `drive`, `dropbox`, `onedrive` or `url`. `items` maps a remote key to `{scoreId, version, …}` so a later sync can update scores in place.

## Goals and sessions

- Goals: `{id, kind, period, target}`, e.g. 30 minutes a day.
- Sessions: `{id, scoreId, setlistId?, bookmarkId?, start, seconds, day}`, one per practice stretch.

## Journal

`{id, createdAt, updatedAt, text, ink[], inkH, scores[]}`

- `text`: what was typed (up to 20,000 characters).
- `ink[]`: handwriting strokes, `{w, pts}`. `pts` is a flat list `[x, y, p, x, y, p, …]` in a space 1000 units wide (so it scales to any screen) and `inkH` units tall; `p` is pen pressure, 0–100. `w` is the base line width.
- `scores[]`: ids of linked scores. A linked score that was deleted is simply skipped.

## Annotations

One record per marked page: `{key, scoreId, uid, items[]}`, where `key` is `"<scoreId>:<page uid>"`.

Every item has `t` (its kind), and usually `c` (color, CSS), `a` (opacity 0–1) and `l` (layer ID).

| `t` | Fields | Drawn as |
|---|---|---|
| `ink` | `p`, `w`, `pr?` | Pen stroke. `p` is a flat list `[x, y, pressure, x, y, pressure, …]`; with `pr` set, pressure varies the width. |
| `hl` | `p`, `w` | Highlighter: like `ink`, drawn translucent and multiplied. |
| `white` | `p`, `w` | Whiteout: a white stroke that covers print. |
| `line`, `arrow` | `x1, y1, x2, y2, w` | Straight line; `arrow` adds a head at the end. |
| `rect`, `fillrect` | `x1, y1, x2, y2, w` | Rectangle outline or solid box. |
| `ellipse` | `x1, y1, x2, y2, w` | Ellipse inside the box. |
| `cresc`, `decresc` | `x1, y1, x2, y2, w` | Hairpin opening right or left. |
| `bracket` | `x1, y1, x2, y2, w` | Square bracket along the top edge. |
| `slur` | `x1, y1, x2, y2, w` | Curve from start to end. |
| `text` | `x, y, text, s, i, b, f?` | Text whose top-left is at `x, y`; `s` size, `i` italic, `b` bold, `f` font. |
| `stamp` | `x, y, s, z` | A stamp centered at `x, y`. `s` is the stamp's ID (e.g. `vlv13` for valves 1 and 3), `z` its size. Custom stamps are kept in the `customStamps` setting. |

## Compatibility promise

- New fields can be added at any time. Readers ignore what they don't know, and writers keep it.
- Renaming or removing a field, or changing what one means, requires a new `version`. Standlight will keep reading version 1.
- Restores merge by ID, and the newer `updatedAt` wins, so a backup from an older device never overwrites newer edits.
