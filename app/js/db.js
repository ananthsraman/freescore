// Standlight storage layer — IndexedDB wrapper with an in-memory cache for metadata.
// Blobs (PDFs, audio) live in the "files" store and are loaded lazily.

// The library's on-device storage keeps the name it was created under before the app was renamed: renaming it
// would leave every existing library behind. It is never shown. The test page uses its own database.
const DB_NAME = globalThis.SL_DB_NAME || ['free', 'score'].join('');
const DB_VERSION = 2; // 2: adds the journal store (upgrading only adds stores; nothing existing changes)
const STORES = {
  files: 'id',        // {id, blob, name, type, size}; {id, bytes, …} where Blobs can't be stored (Safari private browsing)
  scores: 'id',       // score metadata (see newScore)
  bookmarks: 'id',    // {id, scoreId, title, start, end, ...meta}
  setlists: 'id',     // {id, title, folder, items[], smart}
  folders: 'path',    // explicit folders {path, color, note}
  annotations: 'key', // key `${scoreId}:${pageUid}` -> {key, scoreId, uid, items[]}
  hubs: 'id',         // shared hub subscriptions
  sessions: 'id',     // practice log {id, scoreId, setlistId, start, seconds}
  goals: 'id',
  journal: 'id',      // journal entries {id, createdAt, updatedAt, text, ink[], inkH, scores[]}
  settings: 'key',    // {key, value}
  snapshots: 'id',    // automatic metadata snapshots (no blobs)
};

let dbp = null;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const [name, keyPath] of Object.entries(STORES)) {
        if (!db.objectStoreNames.contains(name)) {
          const os = db.createObjectStore(name, { keyPath });
          if (name === 'annotations') os.createIndex('scoreId', 'scoreId');
          if (name === 'bookmarks') os.createIndex('scoreId', 'scoreId');
          if (name === 'sessions') os.createIndex('scoreId', 'scoreId');
        }
      }
    };
    req.onblocked = () => { const m = document.querySelector('#boot .small'); if (m) m.textContent = 'Finishing an update: Standlight is still open in another tab or window. It continues once that one is closed.'; };
    req.onsuccess = () => { const d = req.result; d.onversionchange = () => d.close(); resolve(d); }; // let a newer copy of the app upgrade
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function wrap(req) {
  return new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
}

async function tx(store, mode = 'readonly') {
  const db = await open();
  return db.transaction(store, mode).objectStore(store);
}

// Safari's Private Browsing can't keep files (Blobs) in IndexedDB: put() throws "BlobURLs are not yet supported".
// Files then go in as raw bytes, which every browser can store, and come back out as Blobs.
let filesAsBytes = false;
const blobRefused = e => e?.name === 'DataCloneError' || /blob/i.test(e?.message || '');
async function asBytes(v) { const { blob, ...rest } = v; return { ...rest, bytes: await blob.arrayBuffer(), type: v.type || blob.type || '' }; }
const fromBytes = r => (r && !r.blob && r.bytes) ? { ...r, blob: new Blob([r.bytes], { type: r.type || '' }) } : r;
export const db = {
  async get(store, key) { const r = await wrap((await tx(store)).get(key)); return store === 'files' ? fromBytes(r) : r; },
  async all(store) { return wrap((await tx(store)).getAll()); },
  async put(store, value) {
    if (store === 'files' && value?.blob instanceof Blob) {
      if (filesAsBytes) value = await asBytes(value);
      else try { return await wrap((await tx(store, 'readwrite')).put(value)); }
      catch (e) { if (!blobRefused(e)) throw e; filesAsBytes = true; value = await asBytes(value); }
    }
    return wrap((await tx(store, 'readwrite')).put(value));
  },
  __forceFilesAsBytes(on) { filesAsBytes = on; }, // tests
  async del(store, key) { await recordTomb(store, [key]); return wrap((await tx(store, 'readwrite')).delete(key)); },
  async keys(store) { return wrap((await tx(store)).getAllKeys()); },
  async clear(store) { return wrap((await tx(store, 'readwrite')).clear()); },
  async byIndex(store, index, value) { return wrap((await tx(store)).index(index).getAll(value)); },
  async putMany(store, values) {
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction(store, 'readwrite');
      const os = t.objectStore(store);
      for (const v of values) os.put(v);
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error);
    });
  },
  async delMany(store, keys) {
    await recordTomb(store, keys);
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction(store, 'readwrite');
      const os = t.objectStore(store);
      for (const k of keys) os.delete(k);
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error);
    });
  },
  stores: Object.keys(STORES),
};

// ---------- Tombstones: dated records of deletions, so sync can propagate them ----------
const TOMB_STORES = new Set(['scores', 'bookmarks', 'setlists', 'folders', 'hubs', 'goals', 'journal', 'sessions', 'annotations']);
let tombCache = null;
export async function getTombstones() { if (!tombCache) tombCache = (await db.get('settings', '_tombstones'))?.value || {}; return tombCache; }
export async function setTombstones(t) { tombCache = t; await db.put('settings', { key: '_tombstones', value: t }); }
async function recordTomb(store, keys) {
  if (!TOMB_STORES.has(store) || !keys.length) return;
  const t = await getTombstones(), now = Date.now(), cutoff = now - 180 * 864e5;
  for (const k of keys) t[store + ':' + k] = now;
  for (const k in t) if (t[k] < cutoff) delete t[k];
  await setTombstones(t);
}

// ---------- In-memory state (metadata only) ----------
export const state = {
  scores: new Map(),
  bookmarks: new Map(),
  setlists: new Map(),
  folders: new Map(),
  hubs: new Map(),
  goals: new Map(),
  journal: new Map(),
  settings: {},
  listeners: new Set(),
};

export const DEFAULT_SETTINGS = {
  theme: 'light',             // light (default) | dark | auto
  pageTheme: 'normal',        // normal | sepia | night | contrast
  pageTurn: 'tap-swipe',      // tap zones + swipe
  pedalDebounce: 350,         // ms: ignore a second pedal press this soon (stops accidental double turns)
  tapZones: 'sides',          // sides | thirds (left back / right+bottom forward)
  turnAnimation: 'fade',      // none | fade (crossfade, nothing moves) | slide (a full page width)
  halfPage: false,
  twoUp: 'auto',              // auto (landscape) | always | never
  landscape: 'spread',        // in landscape: spread (two pages side by side) | width (one page, fit width, turns in halves)
  scrollMode: false,          // continuous vertical scrolling
  displayMode: 'fit',         // fit | width | zoom
  pencilOnly: true,           // Apple Pencil draws, finger turns/pans
  pencilAnnotates: true,      // a Pencil touching the page in the reader starts annotating
  pedalKeys: { next: ['ArrowRight', 'ArrowDown', 'PageDown', ' '], prev: ['ArrowLeft', 'ArrowUp', 'PageUp'] },
  faceTurns: 'off',           // face gestures turn pages: off | wink | head (front camera, on-device)
  midiTurns: false,           // MIDI pedals turn pages (opt-in: asks for the browser's MIDI permission)
  midiMap: { next: ['cc:64'], prev: ['cc:67'] }, // sustain pedal forward, soft pedal back
  keepAwake: true,
  libraryView: 'grid',
  librarySort: 'title',
  showBookmarksInLibrary: true,
  a4: 440,
  transpose: 0,
  metronomeSound: 'wood',
  trackPractice: true,
  pins: [],                   // pinned hubs [{type, ref, title, color}]
  presets: null,              // annotation presets (filled by annotate.js)
  customStamps: [],
  recent: [],                 // [{type, id, at}]
  driveClientId: '',
  driveApiKey: '',
  dropboxAppKey: '',
  onedriveClientId: '',
  lastBackup: 0,
  backupReminderDays: 0, // off: Standlight never nags; the user can turn a reminder on
  stageLock: false,
  performanceMode: false,
  findSource: 'all',          // Find Music: last library picked (all / openscore / mutopia / imslp / cpdl)
  nextPreview: false,         // sliver of the next page's first line under the current page (single-page view)     // setlists only; the user turns it on (Settings, setlist Perform button or reader options)
  faceGestures: false,
  autoCropOnImport: false,
  lastOpenedPath: '',
};

export async function loadState() {
  const [scores, bookmarks, setlists, folders, hubs, goals, journal, settings] = await Promise.all(
    ['scores', 'bookmarks', 'setlists', 'folders', 'hubs', 'goals', 'journal', 'settings'].map(s => db.all(s)));
  state.journal.clear(); journal.forEach(j => state.journal.set(j.id, j));
  scores.forEach(s => state.scores.set(s.id, s));
  bookmarks.forEach(b => state.bookmarks.set(b.id, b));
  setlists.forEach(s => state.setlists.set(s.id, s));
  folders.forEach(f => state.folders.set(f.path, f));
  hubs.forEach(h => state.hubs.set(h.id, h));
  goals.forEach(g => state.goals.set(g.id, g));
  state.settings = { ...DEFAULT_SETTINGS };
  for (const { key, value } of settings) if (key[0] !== '_') state.settings[key] = value;
}

export function onChange(fn) { state.listeners.add(fn); return () => state.listeners.delete(fn); }
let notifyQueued = false;
export function notify(what = 'all') {
  if (notifyQueued) return;
  notifyQueued = true;
  queueMicrotask(() => { notifyQueued = false; state.listeners.forEach(fn => { try { fn(what); } catch (e) { console.error(e); } }); });
}

export async function setSetting(key, value) {
  state.settings[key] = value;
  await db.put('settings', { key, value });
  notify('settings');
}

export async function saveScore(score) {
  score.updatedAt = Date.now();
  state.scores.set(score.id, score);
  await db.put('scores', score);
  notify('scores');
}
export async function saveBookmark(b) {
  b.updatedAt = Date.now();
  state.bookmarks.set(b.id, b);
  await db.put('bookmarks', b);
  notify('bookmarks');
}
export async function saveSetlist(s) {
  s.updatedAt = Date.now();
  state.setlists.set(s.id, s);
  await db.put('setlists', s);
  notify('setlists');
}
export async function saveFolder(f) {
  f.updatedAt = Date.now();
  state.folders.set(f.path, f);
  await db.put('folders', f);
  notify('folders');
}
export async function saveHub(h) {
  h.updatedAt = Date.now();
  state.hubs.set(h.id, h);
  await db.put('hubs', h);
  notify('hubs');
}
// Journal entries are saved quietly (no notify): the editor saves while you type or draw, and a re-render would interrupt it
export async function saveJournal(j) {
  j.updatedAt = Date.now();
  state.journal.set(j.id, j);
  await db.put('journal', j);
}
export async function deleteJournal(id) { state.journal.delete(id); await db.del('journal', id); }
export async function saveGoal(g) {
  g.updatedAt = Date.now();
  state.goals.set(g.id, g);
  await db.put('goals', g);
  notify('goals');
}

// Every stored file a score owns: the PDF, its MusicXML source, audio tracks and recordings, and Practice Spot takes.
// Backups, syncs and deletion all use this, so nothing is left behind or orphaned.
export function scoreFileIds(s) {
  const out = [];
  if (s.fileId) out.push(s.fileId); if (s.source?.fileId) out.push(s.source.fileId);
  for (const a of s.audio || []) if (a.fileId) out.push(a.fileId);
  for (const sp of s.spots || []) for (const t of sp.takes || []) if (t.fileId) out.push(t.fileId);
  return out;
}
export function uid(prefix = '') {
  const a = new Uint8Array(9); crypto.getRandomValues(a);
  return prefix + Array.from(a, b => b.toString(36).padStart(2, '0')).join('').slice(0, 14);
}

export function newScore(fields = {}) {
  const now = Date.now();
  return {
    id: uid('s_'),
    fileId: null,
    title: 'Untitled',
    composers: [], genres: [], tags: [], labels: [],
    key: '', rating: 0, difficulty: 0, reference: '', duration: 0,
    bpm: 0, timeSig: '4/4', notes: '',
    path: '',                // primary folder path e.g. "Violin/Etudes/Kreutzer"
    aliases: [],             // additional folder paths this score also appears in
    pageCount: 0,
    pages: null,             // [{uid, src, rot, blank?}] display order; null until first open
    pageOffset: 0,           // printed page numbering offset
    crop: {},                // uid -> {x,y,w,h} normalized
    margin: 0,               // uniform zoom-in amount 0..0.2
    layers: [{ id: 'L1', name: 'Markings', visible: true }],
    links: [], buttons: [], flags: [],
    audio: [],               // [{id, fileId, name, kind:'track'|'recording', speed, pitch, loop}]; takes add at, dur, section, pages, bpm, best, note
    beatsPerPage: {},        // uid -> beats, for metronome autoturn
    turnTimes: null,         // replay page turns for audio track
    status: '',              // '', learning, polishing, ready, performed
    favorite: false,
    text: '',                // extracted PDF text for search
    lastPage: 0,
    playCount: 0,
    addedAt: now, openedAt: 0, updatedAt: now, deletedAt: 0,
    hub: null,               // {hubId, remote} when synced from a shared hub
    source: '',              // where it came from (imslp url, drive id ...)
    ...fields,
  };
}

export async function putFile(blob, name = '', id = uid('f_')) {
  await db.put('files', { id, blob, name, type: blob.type, size: blob.size });
  return id;
}
export async function getFileBlob(id) {
  if (id == null || id === '') return null; // a page with no stored file: callers report it as missing
  const rec = await db.get('files', id);
  return rec ? rec.blob : null;
}

export async function getAnnotations(scoreId, pageUid) {
  return (await db.get('annotations', `${scoreId}:${pageUid}`)) || { key: `${scoreId}:${pageUid}`, scoreId, uid: pageUid, items: [] };
}
export async function putAnnotations(rec) {
  if (!rec.items.length) return db.del('annotations', rec.key);
  rec.updatedAt = Date.now();
  return db.put('annotations', rec);
}

export async function requestPersistence() {
  try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch { }
  return false;
}
export async function storageEstimate() {
  try { return await navigator.storage.estimate(); } catch { return null; }
}

// ---------- Where you were: reopening the app returns you to the same score, page and setlist position, or library page ----------
// Kept on this device only (localStorage), per library database, so the test page never touches the real one.
const PLACE_KEY = 'sl.place.' + (globalThis.SL_DB_NAME || 'library');
export function recallPlace() { try { return JSON.parse(localStorage.getItem(PLACE_KEY)) || {}; } catch { return {}; } }
export function rememberPlace(patch) { try { localStorage.setItem(PLACE_KEY, JSON.stringify({ ...recallPlace(), ...patch, at: Date.now() })); } catch { } }

