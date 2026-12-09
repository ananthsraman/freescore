// forScore migration: best-effort reader for .4sb (backup/archive), .4sc (score container),
// .4ss (setlist, incl. the open XML format), plus metadata plists (XML or binary, incl. NSKeyedArchiver).
// forScore's formats are proprietary and undocumented, so every step is heuristic and defensive:
//   1. If the file is a zip → unpack every PDF (keeping folders) and read any plist/xml/csv inside for metadata.
//   2. If it's a plist → mine it for {filename → metadata} records and setlists, apply to the library.
//   3. Otherwise → carve embedded PDFs straight out of the bytes.
import { state, saveScore, newScore, saveBookmark, uid } from './db.js';
import { addPdf, unzip, parseCSV, importCsvMetadata } from './importer.js';
import { cleanPath, joinPath, titleFromFilename, toast } from './util.js';
import { newSetlist, addToSetlist } from './model.js';

const td = new TextDecoder();
const isZip = b => b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
const isBplist = b => td.decode(b.slice(0, 8)) === 'bplist00';
const isXml = b => /^\s*<(\?xml|!DOCTYPE|plist|forScore)/i.test(td.decode(b.slice(0, 200)));

export async function importForScoreFile(file, destPath = '', ui = null) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const base = titleFromFilename(file.name);
  const result = { added: 0, scores: [], meta: 0 };
  const log = (m, c) => ui && ui.log(m, c);

  if (isZip(bytes)) {
    const files = await unzip(bytes);
    const pdfs = [], metas = [];
    for (const [name, data] of Object.entries(files)) {
      if (name.endsWith('/')) continue;
      if (/\.pdf$/i.test(name)) pdfs.push([name, data]);
      else if (/\.(plist|xml|4ss|csv|tsv|json)$/i.test(name) || isBplist(data) || isXml(data)) metas.push([name, data]);
      else if (/\.4sc$/i.test(name)) { const r = await importForScoreFile(new File([data], name.split('/').pop()), destPath, ui); result.added += r.added; result.scores.push(...r.scores); }
    }
    const records = [];
    const setlists = [];
    for (const [name, data] of metas) {
      try {
        if (/\.(csv|tsv)$/i.test(name)) { await importCsvMetadata(td.decode(data)); continue; }
        if (/\.json$/i.test(name)) { mine(JSON.parse(td.decode(data)), records, setlists); continue; }
        const obj = parseAnyPlist(data);
        if (obj && obj.__forScoreSetlist) setlists.push(obj.__forScoreSetlist);
        else if (obj) mine(obj, records, setlists);
      } catch (e) { log(`${name}: metadata not readable (${e.message})`, 'muted'); }
    }
    const recByFile = indexRecords(records);
    let i = 0;
    for (const [name, data] of pdfs) {
      i++; ui && ui.set(i, pdfs.length, `forScore: ${name.split('/').pop()}`);
      const parts = name.split('/'); const fname = parts.pop();
      // forScore keeps files flat in Documents; drop generic container dirs
      const rel = parts.filter(p => !/^(documents|forscore|files|scores|data|contents?)$/i.test(p)).join('/');
      const rec = recByFile.get(fname.toLowerCase());
      try {
        const r = await addPdf(data, { name: fname, path: joinPath(destPath, rel), meta: rec ? toMeta(rec) : {} });
        if (!r.duplicate) { result.added++; result.scores.push(r.score); }
        if (rec) result.meta++;
        if (rec?.bookmarks?.length && !r.duplicate) for (const b of rec.bookmarks) await saveBookmark({ id: uid('b_'), scoreId: r.score.id, title: b.title, start: Math.min(b.start, r.score.pageCount), end: Math.min(b.end, r.score.pageCount), createdAt: Date.now() });
      } catch (e) { log(`${fname}: ${e.message}`, 'err'); }
    }
    await applySetlists(setlists, log);
    log(`forScore: ${result.added} scores, metadata matched for ${result.meta}, ${setlists.length} setlists`);
    return result;
  }

  if (isXml(bytes) || isBplist(bytes)) {
    const obj = parseAnyPlist(bytes);
    if (obj && obj.__forScoreSetlist) { await applySetlists([obj.__forScoreSetlist], log); return result; }
    const records = [], setlists = [];
    mine(obj, records, setlists);
    const n = applyRecordsToLibrary(records);
    await applySetlists(setlists, log);
    // A 4SB "backup" (not archive) has no PDFs: metadata applies to files you've already imported.
    log(`forScore metadata: updated ${n} existing scores, ${setlists.length} setlists. ` + (n === 0 ? 'Tip: import your PDFs first (or use a 4SB Archive), then import this backup again.' : ''));
    // Also carve any embedded PDFs (4sc containers)
  }

  const carved = carvePdfs(bytes);
  let i = 0;
  for (const pdf of carved) {
    i++;
    try {
      const r = await addPdf(pdf, { name: carved.length === 1 ? base + '.pdf' : `${base} ${i}.pdf`, path: destPath });
      if (!r.duplicate) { result.added++; result.scores.push(r.score); }
    } catch (e) { log(`${file.name} part ${i}: ${e.message}`, 'err'); }
  }
  if (!carved.length && !isXml(bytes) && !isBplist(bytes)) log(`${file.name}: no music found inside. In forScore use Tools › Backup › Archive, or share scores as PDF.`, 'err');
  return result;
}

// Find embedded PDF byte ranges
export function carvePdfs(b) {
  const starts = [], out = [];
  const find = (pat, from) => { outer: for (let i = from; i <= b.length - pat.length; i++) { for (let j = 0; j < pat.length; j++) if (b[i + j] !== pat[j]) continue outer; return i; } return -1; };
  const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d], EOF = [0x25, 0x25, 0x45, 0x4f, 0x46];
  let p = 0;
  while ((p = find(PDF, p)) >= 0) { starts.push(p); p += 5; if (starts.length > 2000) break; }
  for (let k = 0; k < starts.length; k++) {
    const s = starts[k], limit = k + 1 < starts.length ? starts[k + 1] : b.length;
    let e = -1, q = s;
    while (true) { const f = find(EOF, q); if (f < 0 || f >= limit) break; e = f; q = f + 5; }
    if (e > s) { let end = e + 5; while (end < limit && (b[end] === 0x0a || b[end] === 0x0d)) end++; out.push(b.slice(s, end)); }
  }
  return out;
}

// ---------- plist parsing ----------
export function parseAnyPlist(bytes) {
  if (isBplist(bytes)) return unarchive(parseBplist(bytes));
  const text = td.decode(bytes);
  if (/<forScore[^>]*kind="setlist"/i.test(text)) return { __forScoreSetlist: parse4ssXml(text) };
  return unarchive(parseXmlPlist(text));
}

export function parseXmlPlist(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const root = doc.querySelector('plist > *') || doc.documentElement;
  const conv = el => {
    switch (el.tagName) {
      case 'dict': { const o = {}; const kids = Array.from(el.children); for (let i = 0; i < kids.length; i += 2) o[kids[i].textContent] = kids[i + 1] ? conv(kids[i + 1]) : null; return o; }
      case 'array': return Array.from(el.children).map(conv);
      case 'string': return el.textContent;
      case 'integer': return parseInt(el.textContent, 10);
      case 'real': return parseFloat(el.textContent);
      case 'true': return true; case 'false': return false;
      case 'date': return el.textContent;
      case 'data': return { __data: el.textContent.trim().slice(0, 64) };
      default: return el.textContent;
    }
  };
  return conv(root);
}

export function parseBplist(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const T = b.length - 32;
  const offSize = b[T + 6], refSize = b[T + 7];
  const num = Number(dv.getBigUint64(T + 8)), top = Number(dv.getBigUint64(T + 16)), tableOff = Number(dv.getBigUint64(T + 24));
  const readN = (pos, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[pos + i]; return v; };
  const offsets = []; for (let i = 0; i < num; i++) offsets.push(readN(tableOff + i * offSize, offSize));
  const memo = new Map();
  const obj = (ref, depth = 0) => {
    if (depth > 200) return null;
    if (memo.has(ref)) return memo.get(ref);
    let pos = offsets[ref]; const m = b[pos]; const hi = m >> 4, lo = m & 15; pos++;
    const len = () => { if (lo !== 15) return lo; const im = b[pos] & 15; const n = 1 << im; const v = readN(pos + 1, n); pos += 1 + n; return v; };
    let v = null;
    switch (hi) {
      case 0: v = lo === 8 ? false : lo === 9 ? true : null; break;
      case 1: { const n = 1 << lo; v = n === 8 ? Number(dv.getBigInt64(pos)) : readN(pos, n); break; }
      case 2: v = lo === 2 ? dv.getFloat32(pos) : dv.getFloat64(pos); break;
      case 3: v = new Date((978307200 + dv.getFloat64(pos)) * 1000).toISOString(); break;
      case 4: { const n = len(); v = { __data: n, __bytes: b.slice(pos, pos + Math.min(n, 4e6)) }; break; }
      case 5: { const n = len(); v = String.fromCharCode(...b.slice(pos, pos + n)); break; }
      case 6: { const n = len(); let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(dv.getUint16(pos + i * 2)); v = s; break; }
      case 8: v = { __uid: readN(pos, lo + 1) }; break;
      case 10: case 12: { const n = len(); v = []; memo.set(ref, v); for (let i = 0; i < n; i++) v.push(obj(readN(pos + i * refSize, refSize), depth + 1)); return v; }
      case 13: { const n = len(); v = {}; memo.set(ref, v); for (let i = 0; i < n; i++) { const k = obj(readN(pos + i * refSize, refSize), depth + 1); v[String(k)] = obj(readN(pos + (n + i) * refSize, refSize), depth + 1); } return v; }
      default: v = null;
    }
    memo.set(ref, v);
    return v;
  };
  return obj(top);
}

// Resolve NSKeyedArchiver graphs into plain objects
export function unarchive(o) {
  if (!o || typeof o !== 'object' || !o.$objects || !o.$top) return o;
  const objs = o.$objects; const memo = new Map();
  const res = (x, d = 0) => {
    if (d > 60) return null;
    if (x && typeof x === 'object' && '__uid' in x) {
      const id = x.__uid; if (memo.has(id)) return memo.get(id);
      const raw = objs[id];
      if (raw === '$null') return null;
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        if (raw['NS.keys'] && raw['NS.objects']) { const out = {}; memo.set(id, out); raw['NS.keys'].forEach((k, i) => out[String(res(k, d + 1))] = res(raw['NS.objects'][i], d + 1)); return out; }
        if (raw['NS.objects']) { const out = []; memo.set(id, out); raw['NS.objects'].forEach(v => out.push(res(v, d + 1))); return out; }
        if ('NS.string' in raw) return raw['NS.string'];
        if ('NS.time' in raw) return new Date((978307200 + raw['NS.time']) * 1000).toISOString();
        if ('NS.relative' in raw) return res(raw['NS.relative'], d + 1);
        const out = {}; memo.set(id, out);
        for (const [k, v] of Object.entries(raw)) if (k !== '$class') out[k] = res(v, d + 1);
        return out;
      }
      return raw;
    }
    if (Array.isArray(x)) return x.map(v => res(v, d + 1));
    return x;
  };
  const top = {}; for (const [k, v] of Object.entries(o.$top)) top[k] = res(v);
  return top;
}

// The open .4ss XML setlist format
export function parse4ssXml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const root = doc.documentElement;
  return {
    title: root.getAttribute('title') || 'Imported Setlist',
    items: Array.from(root.children).map(el => ({ kind: el.tagName.toLowerCase(), title: el.getAttribute('title') || '', path: el.getAttribute('path') || '', data: el.getAttribute('data') || '' })),
  };
}

// ---------- Heuristic mining ----------
const KEYMAP = [
  [/^(file|filename|path|documentpath|relativepath|url|name)$/i, 'file'],
  [/title/i, 'title'], [/composer|artist|author/i, 'composers'], [/genre/i, 'genres'], [/^tags?$|keywords/i, 'tags'],
  [/label/i, 'labels'], [/rating/i, 'rating'], [/difficulty/i, 'difficulty'], [/^key$|keysig|musicalkey/i, 'key'],
  [/bpm|tempo/i, 'bpm'], [/duration|length/i, 'duration'], [/reference/i, 'reference'], [/library|libraries/i, 'folder'],
];
function mine(o, records, setlists, depth = 0, parentKey = '') {
  if (!o || typeof o !== 'object' || depth > 40) return;
  if (Array.isArray(o)) {
    if (/setlist/i.test(parentKey) && o.length) { /* list of setlists */ }
    o.forEach(x => mine(x, records, setlists, depth + 1, parentKey)); return;
  }
  const keys = Object.keys(o);
  const rec = {};
  for (const k of keys) {
    const v = o[k];
    for (const [re, f] of KEYMAP) if (re.test(k) && (typeof v === 'string' || typeof v === 'number' || (Array.isArray(v) && v.every(x => typeof x === 'string')))) { if (!(f in rec)) rec[f] = v; break; }
  }
  let file = typeof rec.file === 'string' ? rec.file : null;
  if (!file) for (const k of keys) if (typeof o[k] === 'string' && /\.pdf$/i.test(o[k])) { file = o[k]; break; }
  // bookmarks: any array of dicts with a title and a start page
  const bms = [];
  for (const k of keys) if (/bookmark/i.test(k) && Array.isArray(o[k])) for (const b of o[k]) {
    if (!b || typeof b !== 'object') continue;
    const t = b.title || b.name || b.Title;
    const st = parseInt(b.startPage ?? b.start ?? b.firstPage ?? b.page ?? b.StartPage);
    if (t && st > 0) bms.push({ title: String(t), start: st, end: Math.max(st, parseInt(b.endPage ?? b.end ?? b.lastPage ?? b.EndPage) || st) });
  }
  if (file && /\.pdf$/i.test(file) && (rec.title || rec.composers || rec.genres || rec.tags || rec.rating != null || bms.length)) records.push({ ...rec, file, bookmarks: bms });
  // setlist-looking dict: has a title and an array of pdf references
  const title = o.title || o.name || o.Title || o.Name;
  for (const k of keys) {
    const v = o[k];
    if (Array.isArray(v) && typeof title === 'string' && (/setlist/i.test(parentKey + k) || /items|scores|contents/i.test(k))) {
      const files = v.map(x => typeof x === 'string' ? x : (x && typeof x === 'object' ? (Object.values(x).find(y => typeof y === 'string' && /\.pdf$/i.test(y))) : null)).filter(x => typeof x === 'string' && /\.pdf$/i.test(x));
      if (files.length) setlists.push({ title, items: files.map(f => ({ kind: 'score', path: f })) });
    }
  }
  for (const k of keys) mine(o[k], records, setlists, depth + 1, k);
}
function indexRecords(records) {
  const m = new Map();
  for (const r of records) m.set(String(r.file).split('/').pop().toLowerCase(), r);
  return m;
}
const arr = v => Array.isArray(v) ? v.map(String) : (v ? String(v).split(/[,;\n]/).map(s => s.trim()).filter(Boolean) : []);
function toMeta(r) {
  const m = {};
  if (r.title) m.title = String(r.title);
  if (r.composers) m.composers = arr(r.composers);
  if (r.genres) m.genres = arr(r.genres);
  if (r.tags) m.tags = arr(r.tags);
  if (r.labels) m.labels = arr(r.labels);
  if (r.rating != null) m.rating = Math.max(0, Math.min(5, parseInt(r.rating) || 0));
  if (r.difficulty != null) m.difficulty = Math.max(0, Math.min(3, parseInt(r.difficulty) || 0));
  if (r.key) m.key = String(r.key);
  if (r.bpm) m.bpm = parseInt(r.bpm) || 0;
  if (r.duration) m.duration = parseInt(r.duration) || 0;
  if (r.reference) m.reference = String(r.reference);
  if (r.folder && typeof r.folder === 'string') m.path = cleanPath('forScore/' + r.folder);
  return m;
}
function applyRecordsToLibrary(records) {
  const idx = indexRecords(records); let n = 0;
  for (const s of state.scores.values()) {
    const r = s.filename && idx.get(s.filename.toLowerCase());
    if (r) { Object.assign(s, toMeta(r)); saveScore(s); n++; }
  }
  return n;
}
async function applySetlists(setlists, log) {
  const findScore = (p, title) => {
    const fn = (p || '').split('/').pop().toLowerCase();
    const tl = (title || '').toLowerCase();
    const live = Array.from(state.scores.values()).filter(s => !s.deletedAt);
    return live.find(s => (s.filename || '').toLowerCase() === fn) ||
      live.find(s => (s.filename || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '') === fn.normalize('NFD').replace(/[̀-ͯ]/g, '')) ||
      (tl && live.find(s => s.title.toLowerCase() === tl)) ||
      live.find(s => s.title.toLowerCase() === titleFromFilename(fn));
  };
  for (const sl of setlists) {
    const nsl = await newSetlist(sl.title || 'forScore Setlist', 'forScore');
    const items = [];
    for (const it of sl.items) {
      if (it.kind === 'placeholder') { items.push({ type: 'placeholder', title: it.title }); continue; }
      let s = findScore(it.path, it.kind === 'score' ? it.title : '');
      if (!s && it.data) {
        try {
          const bin = Uint8Array.from(atob(it.data), c => c.charCodeAt(0));
          s = (await addPdf(bin, { name: it.path || (it.title + '.pdf'), path: 'forScore' })).score;
        } catch { }
      }
      if (s) items.push({ type: 'score', id: s.id });
      else items.push({ type: 'placeholder', title: (it.title || it.path) + ' (missing)' });
    }
    await addToSetlist(nsl, items);
    log && log(`Setlist “${nsl.title}”: ${items.length} items`);
  }
}
