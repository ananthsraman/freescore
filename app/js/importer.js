// Importing: PDFs, images, text, zips (with full folder structure), dropped folders,
// forScore files, Standlight backups, CSV metadata.
import { state, newScore, saveScore, putFile, uid, db, notify } from './db.js';
import { loadDocFromData, inspectPdf, defaultPages, makeThumb, detectCrop } from './pdf.js';
import { cleanPath, joinPath, guessFromFilename, titleFromFilename, toast, h, sheet, btn } from './util.js';
import { createFolder } from './model.js';

const ext = n => (n.match(/\.([a-z0-9]+)$/i) || [, ''])[1].toLowerCase();
export const IMAGE_EXT = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'bmp', 'tif', 'tiff'];
export const TEXT_EXT = ['txt', 'md', 'chordpro', 'cho', 'crd', 'lrc'];
export const AUDIO_EXT = ['mp3', 'm4a', 'aac', 'wav', 'aif', 'aiff', 'caf', 'ogg', 'flac'];
export const ACCEPT_ALL = '.pdf,.musicxml,.mxl,.xml,.zip,.4sc,.4sb,.4ss,.standlight,.freescore,.csv,.tsv,.txt,.md,.cho,.chordpro,image/*,application/pdf,application/zip';

// ---------- Progress UI ----------
export function progressUI(title) {
  const bar = h('div', { class: 'progress' }, h('div', { class: 'progress-fill' }));
  const label = h('div', { class: 'muted small' }, 'Starting…');
  const log = h('div', { class: 'import-log' });
  let cancelled = false;
  const s = sheet(title, h('div', { class: 'dlg' }, label, bar, log), { size: 'small', modal: true, right: btn('Cancel', () => { cancelled = true; }) });
  return {
    set(i, n, text) { bar.firstChild.style.width = (n ? (100 * i / n) : 0) + '%'; label.textContent = text || `${i} of ${n}`; },
    log(msg, cls = '') { log.append(h('div', { class: cls }, msg)); log.scrollTop = 1e9; },
    get cancelled() { return cancelled; },
    done(msg) {
      label.textContent = msg || 'Done';
      bar.firstChild.style.width = '100%';
      s.head.lastChild.replaceWith(btn('Done', s.close, { class: 'primary-text' }));
      setTimeout(() => { if (!log.children.length || log.querySelectorAll('.err').length === 0) s.close(); }, 900);
    },
    close: s.close,
  };
}

// ---------- Hashing for duplicate detection ----------
async function hashBuf(buf) {
  const d = await crypto.subtle.digest('SHA-1', buf);
  return Array.from(new Uint8Array(d), b => b.toString(16).padStart(2, '0')).join('');
}
function existingByHash(hash) {
  for (const s of state.scores.values()) if (s.hash === hash && !s.deletedAt) return s;
  return null;
}

// ---------- Duplicate check on import ----------
// An identical file already in the library: let the user choose. Silent when there's no match.
export async function findDuplicate(bytes) {
  const buf = bytes instanceof ArrayBuffer ? bytes : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return existingByHash(await hashBuf(buf));
}
// Merge = no second copy: the existing score also shows in the folder you imported into.
export async function mergeDuplicate(ex, path) {
  path = cleanPath(path);
  if (path && path !== cleanPath(ex.path) && !(ex.aliases || []).map(cleanPath).includes(path)) {
    ex.aliases = [...(ex.aliases || []), path]; await createFolder(path); await saveScore(ex);
  }
  return ex;
}
// Resolves to { action: 'keep' | 'merge' | 'skip', all: boolean }
export function askDuplicate(name, ex, path, more) {
  return new Promise(resolve => {
    let done = false;
    const all = h('input', { type: 'checkbox' });
    const where = ex.path || 'Files';
    const pick = action => { done = true; s.close(); resolve({ action, all: all.checked }); };
    const s = sheet('Already in your library', h('div', { class: 'dlg' },
      h('p', {}, '“', name, '” is the same file as “', ex.title, '” in ', h('b', {}, where), '.'),
      h('div', { class: 'col gap' },
        btn('Keep both', () => pick('keep'), { class: 'sm' }), h('div', { class: 'tiny muted' }, 'Adds a second, separate copy.'),
        btn('Merge', () => pick('merge'), { class: 'sm' }), h('div', { class: 'tiny muted' }, cleanPath(path) && cleanPath(path) !== cleanPath(ex.path) ? `One score that shows in both ${where} and ${cleanPath(path)}.` : 'Keeps the one you have; nothing new is added.'),
        btn('Skip', () => pick('skip'), { class: 'sm' }), h('div', { class: 'tiny muted' }, 'Leaves this file out.')),
      more ? h('label', { class: 'row gap small', style: { marginTop: '10px' } }, all, 'Do the same for other duplicates in this import') : null),
      { size: 'small', onClose: () => { if (!done) resolve({ action: 'skip', all: false }); } });
  });
}

// ---------- Core: add one PDF ----------
export async function addPdf(bytes, { name = 'Untitled.pdf', path = '', meta = {}, dedupe = true, source = '' } = {}) {
  const buf = bytes instanceof ArrayBuffer ? bytes : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const hash = await hashBuf(buf);
  if (dedupe) {
    const ex = existingByHash(hash);
    if (ex && cleanPath(ex.path) === cleanPath(path)) return { score: ex, duplicate: true };
  }
  const doc = await loadDocFromData(new Uint8Array(buf.slice(0)));
  const info = await inspectPdf(doc);
  doc.destroy();
  const blob = new Blob([buf], { type: 'application/pdf' });
  const fileId = await putFile(blob, name);
  const g = guessFromFilename(name);
  const junkName = /^(imslp|pmlp|scan|img|document|untitled|\d+)/i.test(titleFromFilename(name));
  const goodInfoTitle = info.title && !/^(microsoft|untitled|document|\s*$)/i.test(info.title) && info.title.length < 120;
  const score = newScore({
    fileId, hash, source,
    title: (junkName && goodInfoTitle) ? info.title : g.title,
    composers: g.composer ? [g.composer] : (info.author && info.author.length < 60 ? [info.author] : []),
    tags: info.keywords ? info.keywords.split(/[,;]/).map(s => s.trim()).filter(Boolean).slice(0, 10) : [],
    path: cleanPath(path), pageCount: info.pageCount, pages: defaultPages(info.pageCount),
    text: info.text, size: blob.size, filename: name,
    ...meta,
  });
  if (info.outline.length) score.outline = info.outline;
  if (state.settings.autoCropOnImport) {
    try { const c = await detectCrop(score, score.pages[0]); if (c) score.pages.forEach(p => score.crop[p.uid] = c); } catch { }
  }
  score.thumb = await makeThumb(score, score.pages[0]);
  await saveScore(score);
  if (score.path) await createFolder(score.path);
  return { score, duplicate: false };
}

// ---------- Images → PDF ----------
export async function imagesToPdf(files, { enhance = false } = {}) {
  const { PDFDocument } = window.PDFLib;
  const pdf = await PDFDocument.create();
  for (const f of files) {
    const jpg = await imageToJpeg(f, enhance);
    const img = await pdf.embedJpg(jpg.bytes);
    const page = pdf.addPage([jpg.w, jpg.h]);
    page.drawImage(img, { x: 0, y: 0, width: jpg.w, height: jpg.h });
  }
  return pdf.save();
}
export async function imageToJpeg(file, enhance = false, maxDim = 2400) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    let w = img.naturalWidth, hgt = img.naturalHeight;
    const k = Math.min(1, maxDim / Math.max(w, hgt)); w = Math.round(w * k); hgt = Math.round(hgt * k);
    const c = document.createElement('canvas'); c.width = w; c.height = hgt;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, hgt);
    ctx.drawImage(img, 0, 0, w, hgt);
    if (enhance) enhanceScan(ctx, w, hgt);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
    return { bytes: new Uint8Array(await blob.arrayBuffer()), w: w * 72 / 150, h: hgt * 72 / 150 };
  } finally { URL.revokeObjectURL(url); }
}
// Simple "document scan" filter: grayscale + adaptive-ish contrast (whitens paper, darkens ink)
export function enhanceScan(ctx, w, hgt) {
  const im = ctx.getImageData(0, 0, w, hgt); const d = im.data;
  let sum = 0; for (let i = 0; i < d.length; i += 16) sum += (d[i] + d[i + 1] + d[i + 2]) / 3; const mean = sum / (d.length / 16);
  const white = Math.min(250, mean + 25), black = Math.max(0, mean - 110);
  for (let i = 0; i < d.length; i += 4) {
    const g = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
    let v = (g - black) / (white - black) * 255; v = v > 235 ? 255 : v < 0 ? 0 : v;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  ctx.putImageData(im, 0, 0);
}

// ---------- Text → PDF (rendered to canvas so any language works) ----------
export async function textToPdf(text, title = '') {
  const { PDFDocument } = window.PDFLib;
  const pdf = await PDFDocument.create();
  const W = 1275, H = 1650, M = 110, fs = 34, lh = fs * 1.45; // 150dpi letter
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const isChord = /\[[A-G][#b]?(m|maj|min|dim|aug|sus|add)?\d*\]/.test(text) || /^\{(title|t):/m.test(text);
  const lines = [];
  const wrap = (line, font) => {
    ctx.font = font;
    if (ctx.measureText(line).width <= W - 2 * M) return [line];
    const words = line.split(' '); const out = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > W - 2 * M && cur) { out.push(cur); cur = w; } else cur = t; }
    if (cur) out.push(cur); return out;
  };
  if (title) lines.push({ t: title, font: `bold ${fs * 1.4}px Georgia, serif`, h: lh * 1.6 });
  for (let raw of text.replace(/\r/g, '').split('\n')) {
    const m = raw.match(/^\{(title|t|subtitle|st):\s*(.*)\}$/i);
    if (m) { lines.push({ t: m[2], font: `bold ${fs * (m[1][0] === 't' ? 1.4 : 1.1)}px Georgia, serif`, h: lh * 1.5 }); continue; }
    if (/^\{.*\}$/.test(raw)) continue;
    if (isChord && /\[/.test(raw)) {
      // ChordPro: chords above lyrics
      let chords = '', lyr = '';
      raw.replace(/([^\[]*)(\[([^\]]+)\])?/g, (all, txt, _b, ch) => { lyr += txt; if (ch) { chords = chords.padEnd(lyr.length) + ch + ' '; } return ''; });
      lines.push({ t: chords, font: `bold ${fs}px Menlo, monospace`, h: lh, color: '#1a5fb4' });
      wrap(lyr, `${fs}px Menlo, monospace`).forEach(t => lines.push({ t, font: `${fs}px Menlo, monospace`, h: lh }));
    } else {
      const font = isChord ? `${fs}px Menlo, monospace` : `${fs}px Georgia, serif`;
      (raw ? wrap(raw, font) : ['']).forEach(t => lines.push({ t, font, h: lh }));
    }
  }
  let y = M, pageLines = [];
  const pages = [];
  for (const l of lines) { if (y + l.h > H - M) { pages.push(pageLines); pageLines = []; y = M; } pageLines.push(l); y += l.h; }
  pages.push(pageLines);
  for (const pl of pages) {
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    let yy = M;
    for (const l of pl) { ctx.font = l.font; ctx.fillStyle = l.color || '#111'; ctx.textBaseline = 'top'; ctx.fillText(l.t, M, yy); yy += l.h; }
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
    const img = await pdf.embedJpg(new Uint8Array(await blob.arrayBuffer()));
    const page = pdf.addPage([612, 792]);
    page.drawImage(img, { x: 0, y: 0, width: 612, height: 792 });
  }
  return pdf.save();
}

// ---------- Zip ----------
export function unzip(bytes) {
  return new Promise((res, rej) => window.fflate.unzip(bytes, { filter: f => !/(^|\/)(__MACOSX|\.DS_Store|\._)/.test(f.name) }, (err, out) => err ? rej(err) : res(out)));
}

// ---------- Entry point: a list of {file, rel} where rel is folder path relative to import root ----------
export async function importItems(items, destFolder = '', opts = {}) {
  destFolder = cleanPath(destFolder);
  const ui = opts.silent ? null : progressUI('Importing');
  const res = { added: 0, dup: 0, merged: 0, failed: 0, scores: [] };
  let sticky = null; // a duplicate choice the user applied to the rest of this import
  // Expand zips first to compute totals
  const work = [];
  for (const it of items) {
    const e = ext(it.file.name);
    if (e === 'zip') {
      try {
        const files = await unzip(new Uint8Array(await it.file.arrayBuffer()));
        const zipName = titleFromFilename(it.file.name);
        const names = Object.keys(files).filter(n => !n.endsWith('/'));
        const singleRoot = names.length && names.every(n => n.split('/')[0] === names[0].split('/')[0] && n.includes('/'));
        for (const n of names) {
          const parts = n.split('/'); const fname = parts.pop();
          const rel = joinPath(it.rel, singleRoot ? '' : zipName, parts.join('/'));
          work.push({ file: new File([files[n]], fname), rel });
        }
      } catch (err) { ui && ui.log(`${it.file.name}: could not unzip (${err.message})`, 'err'); res.failed++; }
    } else work.push(it);
  }
  // Group loose images per folder when "combine images" requested
  const imageGroups = new Map();
  const rest = [];
  for (const w of work) {
    if (IMAGE_EXT.includes(ext(w.file.name)) && opts.combineImages) {
      const k = w.rel; if (!imageGroups.has(k)) imageGroups.set(k, []); imageGroups.get(k).push(w);
    } else rest.push(w);
  }
  const total = rest.length + imageGroups.size;
  let i = 0;
  const csvs = [];
  for (const w of rest) {
    if (ui && ui.cancelled) break;
    i++;
    const name = w.file.name, e = ext(name);
    const path = joinPath(destFolder, w.rel);
    ui && ui.set(i, total, `${i} / ${total} · ${name}`);
    try {
      if (e === 'pdf') {
        const buf = await w.file.arrayBuffer();
        const ex = opts.dedupe !== false && (!opts.silent || opts.askDuplicate) ? await findDuplicate(buf) : null;
        if (ex) {
          const c = sticky || await (opts.askDuplicate || askDuplicate)(name, ex, path, i < total);
          if (c.all) sticky = c;
          if (c.action === 'skip') { res.dup++; continue; }
          if (c.action === 'merge') { await mergeDuplicate(ex, path); res.merged++; continue; }
        }
        const r = await addPdf(buf, { name, path, dedupe: opts.dedupe !== false && !ex });
        r.duplicate ? res.dup++ : (res.added++, res.scores.push(r.score));
      } else if (IMAGE_EXT.includes(e)) {
        const bytes = await imagesToPdf([w.file], { enhance: !!opts.enhance });
        const r = await addPdf(bytes, { name: titleFromFilename(name) + '.pdf', path });
        res.added++; res.scores.push(r.score);
      } else if (['musicxml', 'mxl'].includes(e) || (e === 'xml' && /<score-(partwise|timewise)/.test(await w.file.slice(0, 4000).text()))) {
        const { importMusicXml } = await import('./musicxml.js');
        const r = await importMusicXml(w.file, path);
        res.added++; res.scores.push(r.score);
      } else if (TEXT_EXT.includes(e)) {
        const bytes = await textToPdf(await w.file.text(), '');
        const r = await addPdf(bytes, { name: titleFromFilename(name) + '.pdf', path });
        res.added++; res.scores.push(r.score);
      } else if (e === 'csv' || e === 'tsv') {
        csvs.push(w);
      } else if (['4sc', '4sb', '4ss'].includes(e)) {
        const { importForScoreFile } = await import('./forscore.js');
        const r = await importForScoreFile(w.file, path, ui);
        res.added += r.added; res.scores.push(...r.scores);
      } else if (e === 'standlight' || e === 'freescore') { // .freescore: backups from before the rename
        const { restoreBackup } = await import('./backup.js');
        ui && ui.close();
        await restoreBackup(w.file);
        return res;
      } else if (AUDIO_EXT.includes(e)) {
        ui && ui.log(`${name}: audio files attach to a score — open a score › Audio › Add track`, 'muted');
      } else {
        ui && ui.log(`${name}: skipped (unsupported type)`, 'muted');
      }
    } catch (err) {
      console.error(err); res.failed++;
      ui && ui.log(`${name}: ${err.message || err}`, 'err');
    }
  }
  for (const [rel, group] of imageGroups) {
    i++;
    ui && ui.set(i, total, `Combining ${group.length} images`);
    group.sort((a, b) => a.file.name.localeCompare(b.file.name, undefined, { numeric: true }));
    try {
      const bytes = await imagesToPdf(group.map(g => g.file), { enhance: !!opts.enhance });
      const title = rel ? rel.split('/').pop() : titleFromFilename(group[0].file.name);
      const r = await addPdf(bytes, { name: title + '.pdf', path: joinPath(destFolder, rel) });
      res.added++; res.scores.push(r.score);
    } catch (err) { res.failed++; ui && ui.log(err.message, 'err'); }
  }
  for (const c of csvs) {
    try { const n = await importCsvMetadata(await c.file.text()); ui && ui.log(`${c.file.name}: updated metadata for ${n} scores`); }
    catch (err) { ui && ui.log(`${c.file.name}: ${err.message}`, 'err'); }
  }
  const msg = `Imported ${res.added}` + (res.merged ? ` · ${res.merged} merged with scores you have` : '') + (res.dup ? ` · ${res.dup} duplicates skipped` : '') + (res.failed ? ` · ${res.failed} failed` : '');
  ui ? ui.done(msg) : null;
  toast(msg);
  notify('scores');
  return res;
}

// Files from <input> (webkitRelativePath preserved when a folder was chosen)
export function itemsFromFileList(files) {
  return files.map(f => {
    const rp = f.webkitRelativePath || '';
    const rel = rp ? rp.split('/').slice(0, -1).join('/') : '';
    return { file: f, rel };
  });
}

// Drag & drop (supports whole folders via webkitGetAsEntry)
export async function itemsFromDataTransfer(dt) {
  const out = [];
  const entries = [];
  for (const item of dt.items || []) {
    const en = item.webkitGetAsEntry && item.webkitGetAsEntry();
    if (en) entries.push(en); else if (item.kind === 'file') { const f = item.getAsFile(); f && out.push({ file: f, rel: '' }); }
  }
  const walk = async (entry, rel) => {
    if (entry.isFile) {
      const f = await new Promise((res, rej) => entry.file(res, rej));
      out.push({ file: f, rel });
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      const sub = joinPath(rel, entry.name);
      let batch;
      do {
        batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        for (const e of batch) await walk(e, sub);
      } while (batch.length);
    }
  };
  for (const e of entries) await walk(e, '');
  if (!entries.length && !out.length) for (const f of dt.files || []) out.push({ file: f, rel: '' });
  return out;
}

// ---------- CSV metadata (forScore-compatible column names) ----------
export function parseCSV(text) {
  const delim = (text.split('\n')[0].match(/\t/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? '\t' : ',';
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}
const COLS = {
  filename: ['filename', 'file', 'path', 'file name', 'pdf'], title: ['title', 'name'], composers: ['composer', 'composers', 'artist', 'author'],
  genres: ['genre', 'genres'], tags: ['tags', 'tag', 'keywords'], labels: ['labels', 'label'], rating: ['rating'], difficulty: ['difficulty'],
  key: ['key'], reference: ['reference', 'ref'], duration: ['duration', 'time'], bpm: ['bpm', 'tempo'], notes: ['notes', 'comments'],
  folder: ['folder', 'library', 'libraries', 'directory'], setlists: ['setlist', 'setlists'],
};
export async function importCsvMetadata(text) {
  const rows = parseCSV(text);
  if (rows.length < 2) return 0;
  const head = rows[0].map(x => x.trim().toLowerCase());
  const idx = {};
  for (const [k, names] of Object.entries(COLS)) { const i = head.findIndex(hh => names.includes(hh)); if (i >= 0) idx[k] = i; }
  if (idx.filename == null && idx.title == null) throw new Error('CSV needs a filename or title column');
  const byFile = new Map(), byTitle = new Map();
  for (const s of state.scores.values()) {
    if (s.filename) byFile.set(s.filename.toLowerCase(), s);
    byTitle.set((s.title || '').toLowerCase(), s);
  }
  let n = 0;
  const split = v => v.split(/[;,|]/).map(x => x.trim()).filter(Boolean);
  for (const r of rows.slice(1)) {
    const get = k => idx[k] != null ? (r[idx[k]] || '').trim() : '';
    const fn = get('filename').split('/').pop().toLowerCase();
    const s = (fn && byFile.get(fn)) || byTitle.get(get('title').toLowerCase()) || (fn && byTitle.get(titleFromFilename(fn)));
    if (!s) continue;
    if (get('title')) s.title = get('title');
    for (const f of ['composers', 'genres', 'tags', 'labels']) if (get(f)) s[f] = split(get(f));
    if (get('rating')) s.rating = Math.min(5, parseInt(get('rating')) || 0);
    if (get('difficulty')) s.difficulty = Math.min(3, parseInt(get('difficulty')) || 0);
    if (get('key')) s.key = get('key');
    if (get('reference')) s.reference = get('reference');
    if (get('bpm')) s.bpm = parseInt(get('bpm')) || 0;
    if (get('notes')) s.notes = get('notes');
    if (get('duration')) { const p = get('duration').split(':').map(Number); s.duration = p.length === 2 ? p[0] * 60 + p[1] : p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : +p[0] || 0; }
    if (get('folder')) s.path = cleanPath(get('folder'));
    await saveScore(s); n++;
  }
  return n;
}

export function exportCsvMetadata() {
  const cols = ['Filename', 'Title', 'Composers', 'Genres', 'Tags', 'Labels', 'Rating', 'Difficulty', 'Key', 'Reference', 'Duration', 'BPM', 'Folder', 'Aliases', 'Status', 'Pages', 'Notes'];
  const q = v => { v = (v ?? '').toString(); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const lines = [cols.join(',')];
  for (const s of state.scores.values()) {
    if (s.deletedAt) continue;
    lines.push([s.filename || s.title + '.pdf', s.title, s.composers.join('; '), s.genres.join('; '), s.tags.join('; '), s.labels.join('; '), s.rating, s.difficulty, s.key, s.reference,
    s.duration ? `${Math.floor(s.duration / 60)}:${String(s.duration % 60).padStart(2, '0')}` : '', s.bpm || '', s.path, (s.aliases || []).join('; '), s.status, s.pageCount, s.notes].map(q).join(','));
  }
  return new Blob([lines.join('\n')], { type: 'text/csv' });
}

// Fetch a PDF from a URL (works if the server allows CORS)
export async function importFromUrl(url, path = '', meta = {}) {
  const proxy = state.settings.corsProxy;
  let resp;
  try { resp = await fetch(url); } catch (e) {
    if (!proxy) throw new Error('The site blocked direct download (CORS). Download it in Safari and import the file, or set a CORS proxy in Settings.');
    resp = await fetch(proxy + encodeURIComponent(url));
  }
  if (!resp.ok) throw new Error('HTTP ' + resp.status);
  const buf = await resp.arrayBuffer();
  const head = new Uint8Array(buf.slice(0, 5));
  if (String.fromCharCode(...head) !== '%PDF-') throw new Error('That link did not return a PDF');
  const name = decodeURIComponent(url.split('?')[0].split('/').pop() || 'Download.pdf');
  return addPdf(buf, { name: name.endsWith('.pdf') ? name : name + '.pdf', path, meta, source: url });
}
