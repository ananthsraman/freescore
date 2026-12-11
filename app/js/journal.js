// Journal: dated entries you type or write by hand (Apple Pencil, a stylus or a finger), optionally linked to pieces.
// Lesson notes, rehearsal notes, anything. It never asks you to write. Entries live on this device and travel with
// backups and syncs like everything else (store "journal"; see docs/DATA_FORMAT.md).
import { state, uid, saveJournal, deleteJournal } from './db.js';
import { h, icon, btn, sheet, confirmDlg, toast, saveFile } from './util.js';
import { liveScores } from './model.js';

export const MAX_TEXT = 20000;
const W = 1000;                 // handwriting is stored in a 1000-unit-wide space, so it scales to any screen
const START_H = 420, MORE_H = 300, MAX_H = 6000, MIN_CSS_H = 240;

// Saves shortly after you stop typing or lift the pen; anything pending is written at once when the app goes to the background
const pending = new Set();
function saver(fn, ms) {
  let t = null;
  const run = () => { clearTimeout(t); t = null; pending.delete(f); return fn(); };
  const f = () => { clearTimeout(t); t = setTimeout(run, ms); pending.add(f); };
  f.flush = () => (t ? run() : null); f.cancel = () => { clearTimeout(t); t = null; pending.delete(f); };
  return f;
}
document.addEventListener('visibilitychange', () => { if (document.hidden) pending.forEach(f => f.flush()); });
window.addEventListener('pagehide', () => pending.forEach(f => f.flush()));

const fmtDay = t => new Date(t).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const fmtTime = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export function newEntry(scoreIds = []) {
  const now = Date.now();
  return { id: uid('j_'), createdAt: now, updatedAt: now, text: '', ink: [], inkH: START_H, scores: scoreIds.filter(Boolean) };
}
const isEmpty = j => !j.text.trim() && !(j.ink || []).length;
export const entries = () => [...state.journal.values()].sort((a, b) => b.createdAt - a.createdAt);
export const entriesFor = scoreId => entries().filter(j => (j.scores || []).includes(scoreId));
export function searchJournal(q) {
  const s = String(q || '').trim().toLowerCase(); if (!s) return [];
  return entries().filter(j => (j.text || '').toLowerCase().includes(s));
}
// ---------- Getting entries out: share one, or export the whole journal ----------
const pieceNames = j => (j.scores || []).map(id => state.scores.get(id)?.title).filter(Boolean);
export function entryText(j) {
  const names = pieceNames(j);
  return [fmtDay(j.createdAt), names.length ? 'Pieces: ' + names.join(', ') : null, '', (j.text || '').trim(),
    j.ink?.length ? (j.text.trim() ? '\n' : '') + '(Handwriting attached as an image)' : null].filter(x => x != null).join('\n').trim();
}
/** Handwriting as a PNG: dark ink on white, cropped to what was written. */
export async function inkPng(j) {
  if (!j.ink?.length) return null;
  let maxY = 0; for (const s of j.ink) for (let i = 1; i < s.pts.length; i += 3) maxY = Math.max(maxY, s.pts[i]);
  const hgt = Math.min(j.inkH, Math.ceil(maxY + 40)), c = document.createElement('canvas'); c.width = W; c.height = Math.max(80, hgt);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); drawInk(g, j.ink, 1, '#1b1d22');
  return new Promise(r => c.toBlob(r, 'image/png'));
}
const stampName = t => new Date(t).toISOString().slice(0, 10);
export async function shareEntry(j) {
  const text = entryText(j), png = await inkPng(j);
  const files = png ? [new File([png], `journal-${stampName(j.createdAt)}.png`, { type: 'image/png' })] : [];
  const data = { title: 'Journal entry', text, ...(files.length ? { files } : {}) };
  if (navigator.share && (!files.length || navigator.canShare?.(data))) {
    try { await navigator.share(data); return 'shared'; } catch (e) { if (e.name === 'AbortError') return 'cancelled'; }
  }
  try { await navigator.clipboard.writeText(text); toast('Entry text copied'); } catch { }
  if (png) await saveFile(png, files[0].name, 'Journal handwriting');
  return 'copied';
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dataUrl = blob => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });
/** The whole journal (or one piece's entries) as a single HTML file: opens in any browser, prints to PDF. */
export async function exportHtml(list = entries(), title = 'Journal') {
  const parts = [];
  for (const j of list) {
    const png = await inkPng(j), names = pieceNames(j);
    parts.push(`<article><h2>${esc(fmtDay(j.createdAt))}</h2>${names.length ? `<p class="p">${esc(names.join(' · '))}</p>` : ''}` +
      (j.text.trim() ? `<div class="t">${esc(j.text.trim())}</div>` : '') + (png ? `<img alt="Handwriting" src="${await dataUrl(png)}">` : '') + '</article>');
  }
  const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;max-width:760px;margin:2em auto;padding:0 1em;color:#1b1d22}
h1{font-size:1.6em}h2{font-size:1.05em;margin:0 0 .2em}article{border-top:1px solid #ddd;padding:1em 0;break-inside:avoid}.p{color:#666;margin:0 0 .5em}.t{white-space:pre-wrap}img{max-width:100%;border:1px solid #eee;margin-top:.5em}</style>
<h1>${esc(title)}</h1><p class="p">${list.length} entr${list.length === 1 ? 'y' : 'ies'} · exported ${esc(fmtDay(Date.now()))} from Standlight</p>${parts.join('\n')}`;
  return new Blob([html], { type: 'text/html' });
}

export function preview(j) {
  const line = (j.text || '').trim().split('\n').find(Boolean);
  return line ? line.slice(0, 140) : (j.ink?.length ? 'Handwritten' : 'Empty entry');
}

// ---------- Handwriting ----------
// A stroke is { w: base width, pts: [x, y, p, x, y, p, …] } with x/y in the 1000-wide space and p = pressure 0–100.
export function drawInk(ctx, ink, scale, color) {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = color;
  for (const s of ink) {
    const p = s.pts;
    if (p.length === 3) { ctx.beginPath(); ctx.fillStyle = color; ctx.arc(p[0] * scale, p[1] * scale, s.w * scale * 0.5, 0, 7); ctx.fill(); continue; }
    for (let i = 3; i < p.length; i += 3) {
      ctx.beginPath(); ctx.lineWidth = Math.max(0.6, s.w * scale * (0.45 + p[i + 2] / 100));
      ctx.moveTo(p[i - 3] * scale, p[i - 2] * scale); ctx.lineTo(p[i] * scale, p[i + 1] * scale); ctx.stroke();
    }
  }
}
function inkPad(j, save) {
  const canvas = h('canvas', { role: 'img', class: 'jr-ink', 'aria-label': 'Handwriting area' });
  const wrap = h('div', { class: 'jr-ink-wrap' }, canvas);
  const ink = () => getComputedStyle(document.documentElement).getPropertyValue('--text').trim() || '#222';
  let scale = 1;
  const paint = () => {
    const cssW = wrap.clientWidth || 600; scale = cssW / W;
    if (!j.ink.length && j.inkH * scale < MIN_CSS_H) j.inkH = Math.min(MAX_H, Math.ceil(MIN_CSS_H / scale)); // a blank page on a phone still has room to write
    const dpr = window.devicePixelRatio || 1;
    canvas.style.height = Math.round(j.inkH * scale) + 'px';
    canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(j.inkH * scale * dpr);
    const c = canvas.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, cssW, j.inkH * scale);
    drawInk(c, j.ink, scale, ink());
  };
  let cur = null, curId = null, curType = '', erasing = null, penSeen = false, eraserOn = false;
  const history = [];   // this visit's changes, so Undo can also bring back erased strokes
  const at = e => { const r = canvas.getBoundingClientRect(); return [Math.round((e.clientX - r.left) / scale), Math.round((e.clientY - r.top) / scale), Math.round((e.pressure || 0.5) * 100)]; };
  const segDist = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0; return Math.hypot(px - ax - t * dx, py - ay - t * dy); };
  const hits = (st, x, y, r) => { const p = st.pts; if (p.length < 6) return Math.hypot(p[0] - x, p[1] - y) <= r; for (let i = 3; i < p.length; i += 3) if (segDist(x, y, p[i - 3], p[i - 2], p[i], p[i + 1]) <= r) return true; return false; };
  const eraseAt = e => {
    const [x, y] = at(e), r = 12 / scale; let hit = false;
    for (let i = j.ink.length - 1; i >= 0; i--) if (hits(j.ink[i], x, y, r)) { erasing.push({ i, st: j.ink[i] }); j.ink.splice(i, 1); hit = true; }
    if (hit) paint();
  };
  const isEraserTip = e => e.pointerType === 'pen' && (e.button === 5 || (e.buttons & 32));
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button > 0) return;
    if (e.pointerType === 'pen') {
      if (!penSeen) { penSeen = true; canvas.style.touchAction = 'pan-y'; }           // from now on, fingers scroll and a resting palm doesn't draw
      if (cur && curType === 'touch') { j.ink.splice(j.ink.indexOf(cur), 1); cur = null; paint(); } // a palm that landed first
    } else if (e.pointerType === 'touch' && penSeen) return;
    if (cur || erasing) return;                                                    // one stroke at a time
    e.preventDefault(); try { canvas.setPointerCapture(e.pointerId); } catch { }
    curId = e.pointerId; curType = e.pointerType;
    if (eraserOn || isEraserTip(e)) { erasing = []; eraseAt(e); return; }
    cur = { w: e.pointerType === 'pen' ? 3 : 2.6, pts: at(e) }; j.ink.push(cur);
  });
  canvas.addEventListener('pointermove', e => {
    if (e.pointerId !== curId) return;
    if (erasing) { const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : []; for (const ev of (evs.length ? evs : [e])) eraseAt(ev); return; }
    if (!cur) return;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : []; for (const ev of (evs.length ? evs : [e])) cur.pts.push(...at(ev));
    const c = canvas.getContext('2d'), p = cur.pts, n = p.length;
    if (n >= 6) { c.lineCap = 'round'; c.strokeStyle = ink(); c.lineWidth = Math.max(0.6, cur.w * scale * (0.45 + p[n - 1] / 100)); c.beginPath(); c.moveTo(p[n - 6] * scale, p[n - 5] * scale); c.lineTo(p[n - 3] * scale, p[n - 2] * scale); c.stroke(); }
  });
  const end = e => {
    if (e.pointerId !== curId) return; curId = null;
    if (erasing) { if (erasing.length) { history.push({ erased: erasing }); save(); } erasing = null; return; }
    if (!cur) return; history.push({ added: cur }); cur = null; paint(); save();
  };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  const undo = () => {
    const last = history.pop();
    if (last?.erased) for (const { i, st } of last.erased.slice().reverse()) j.ink.splice(Math.min(i, j.ink.length), 0, st);
    else if (last?.added) { const k = j.ink.indexOf(last.added); if (k >= 0) j.ink.splice(k, 1); }
    else if (!j.ink.pop()) return;                                                 // reopened entry: undo the most recent stroke
    paint(); save();
  };
  const eraserBtn = btn('Eraser', () => { eraserOn = !eraserOn; eraserBtn.classList.toggle('on', eraserOn); eraserBtn.setAttribute('aria-pressed', String(eraserOn)); canvas.style.cursor = eraserOn ? 'cell' : ''; }, { icon: 'eraser', class: 'sm ghost' });
  eraserBtn.setAttribute('aria-pressed', 'false');
  // Clear is recorded as if the strokes were removed last-first, so Undo puts them back in order
  const tools = h('div', { class: 'row gap jr-ink-tools' },
    btn('Undo', undo, { icon: 'undo', class: 'sm ghost' }),
    eraserBtn,
    btn('Clear', async () => { if (j.ink.length && await confirmDlg('Clear the handwriting in this entry?', { ok: 'Clear', danger: true })) { history.push({ erased: j.ink.map((st, i) => ({ i, st })).reverse() }); j.ink = []; paint(); save(); } }, { icon: 'trash', class: 'sm ghost' }),
    h('span', { class: 'grow' }),
    btn('More space', () => { j.inkH = Math.min(MAX_H, j.inkH + MORE_H); paint(); save(); }, { icon: 'plus', class: 'sm ghost' }));
  requestAnimationFrame(paint);
  new ResizeObserver(() => paint()).observe(wrap);
  return h('div', { class: 'jr-ink-box' }, tools, wrap);
}

// ---------- Linking pieces ----------
function pickScore(onPick, exclude = []) {
  const all = liveScores().filter(s => !exclude.includes(s.id)).sort((a, b) => (b.openedAt || 0) - (a.openedAt || 0));
  const list = h('div', { class: 'list' });
  const input = h('input', { type: 'search', placeholder: 'Find a piece…', 'aria-label': 'Find a piece' });
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    const hits = (q ? all.filter(s => [s.title, ...(s.composers || [])].join(' ').toLowerCase().includes(q)) : all).slice(0, 40);
    list.replaceChildren(...hits.map(s => h('div', { class: 'lrow click', role: 'button', tabindex: 0, onclick: () => { sh.close(); onPick(s); } },
      icon('music', 18), h('div', { class: 'grow' }, h('div', {}, s.title), h('div', { class: 'small muted' }, (s.composers || []).join(', '))))));
  };
  input.addEventListener('input', draw);
  const sh = sheet('Link a Piece', h('div', {}, input, list), { size: 'small' });
  draw(); setTimeout(() => input.focus(), 50);
}

// ---------- Editor (used on the Journal page and in a panel over the music) ----------
export function editor(j, { onDelete, compact = false } = {}) {
  const box = h('div', { class: 'jr-editor' + (compact ? ' compact' : '') });
  let persisted = !isEmpty(j);
  const save = saver(async () => {
    if (!persisted && isEmpty(j)) return;      // a new entry is kept only once something is in it
    persisted = true; await saveJournal(j);
    stamp.textContent = 'Saved ' + fmtTime(j.updatedAt);
  }, 400);
  const stamp = h('span', { class: 'small muted' }, persisted ? 'Edited ' + (new Date(j.updatedAt).toDateString() === new Date().toDateString() ? fmtTime(j.updatedAt) : new Date(j.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })) : '');
  const text = h('textarea', { class: 'jr-text', rows: compact ? 4 : 6, maxlength: MAX_TEXT, value: j.text, placeholder: 'Type here…', 'aria-label': 'Journal entry text',
    oninput: e => { j.text = e.target.value; grow(); save(); } });
  const grow = () => { text.style.height = 'auto'; text.style.height = Math.min(compact ? 260 : 900, text.scrollHeight + 2) + 'px'; };
  const pieces = h('div', { class: 'row gap wrap jr-pieces' });
  const drawPieces = () => pieces.replaceChildren(
    ...(j.scores || []).map(id => state.scores.get(id)).filter(Boolean).map(s => h('span', { class: 'chip' }, icon('music', 14), s.title,
      h('button', { type: 'button', class: 'x', 'aria-label': `Unlink ${s.title}`, onclick: () => { j.scores = j.scores.filter(x => x !== s.id); drawPieces(); save(); } }, '×'))),
    btn('Link a piece', () => pickScore(s => { j.scores = [...(j.scores || []), s.id]; drawPieces(); save(); }, j.scores || []), { icon: 'link', class: 'sm ghost' }));
  drawPieces();
  box.append(
    h('div', { class: 'row gap' }, h('b', { class: 'grow' }, fmtDay(j.createdAt)), stamp,
      btn('Share entry', () => shareEntry(j), { icon: 'share', iconOnly: true, class: 'ghost sm' }),
      onDelete ? btn('Delete entry', async () => { if (await confirmDlg('Delete this journal entry?', { ok: 'Delete', danger: true })) { save.cancel(); if (persisted) await deleteJournal(j.id); onDelete(); } }, { icon: 'trash', iconOnly: true, class: 'ghost sm' }) : null),
    pieces, text, inkPad(j, save));
  requestAnimationFrame(grow);
  box.flush = () => save.flush();
  return box;
}

// ---------- The Journal page ----------
function entryRow(j, open) {
  const names = (j.scores || []).map(id => state.scores.get(id)?.title).filter(Boolean);
  return h('div', { class: 'lrow click jr-row', role: 'button', tabindex: 0, 'data-id': j.id, 'aria-label': [fmtDay(j.createdAt), preview(j), ...names].join(' · '), onclick: () => open(j) },
    icon(j.ink?.length && !j.text.trim() ? 'pen' : 'book', 20),
    h('div', { class: 'grow', style: { minWidth: 0 } },
      h('div', { class: 'ellipsis' }, preview(j)),
      h('div', { class: 'small muted ellipsis' }, [fmtDay(j.createdAt), ...names].join(' · '))));
}
export async function renderJournal(content, top, r) {
  const L = await import('./library.js'), A = await import('./app.js');
  const forScore = r.scoreId && state.scores.get(r.scoreId);
  if (r.id) {   // one entry
    const j = state.journal.get(r.id) || (r.id === 'new' ? newEntry(forScore ? [forScore.id] : []) : null);
    if (!j) return A.go({ name: 'journal' }, { replace: true });
    L.topbar(top, { title: 'Journal', actions: [btn('Done', () => A.back(), { class: 'sm primary' })], search: false });
    content.replaceChildren(h('div', { class: 'jr-page' }, editor(j, { onDelete: () => A.back() })));
    if (!j.text && !j.ink.length) setTimeout(() => content.querySelector('.jr-text')?.focus(), 60);
    return;
  }
  const list = forScore ? entriesFor(forScore.id) : entries();
  L.topbar(top, { title: forScore ? `Journal · ${forScore.title}` : 'Journal', actions: [list.length ? btn('Export', async () => saveFile(await exportHtml(list, forScore ? `Journal · ${forScore.title}` : 'Journal'), `standlight-journal-${stampName(Date.now())}.html`, 'Journal'), { icon: 'export', class: 'sm' }) : null, btn('New Entry', () => A.go({ name: 'journal', id: 'new', scoreId: forScore?.id }), { icon: 'plus', class: 'sm primary' })] });
  const open = j => A.go({ name: 'journal', id: j.id });
  content.replaceChildren(
    forScore ? h('p', { class: 'small muted' }, `Entries linked to ${forScore.title}. `, h('a', { href: '#', onclick: e => { e.preventDefault(); A.go({ name: 'journal' }); } }, 'All entries')) : null,
    list.length ? h('div', { class: 'list' }, list.map(j => entryRow(j, open)))
      : h('div', { class: 'empty' }, icon('book', 56), h('h3', {}, 'No entries yet'),
        h('p', {}, 'Typed or handwritten notes: lessons, rehearsals, anything. They stay on this device and are included in backups and syncs.'),
        btn('New Entry', () => A.go({ name: 'journal', id: 'new', scoreId: forScore?.id }), { icon: 'plus', class: 'primary' })));
}

// ---------- Over the music: a panel with a new entry for the open piece, and its earlier entries ----------
/** The reader's Journal panel: a new entry for this piece (or `start`, an existing entry), with its earlier entries below. */
export async function openJournalPanel(sc, start = null) {
  const T = await import('./tools.js');
  T.closePanel('journal');
  const body = h('div', { class: 'jr-panel' });
  let ed = null;
  const show = j => {
    const earlier = entriesFor(sc.id).filter(x => x.id !== j.id);
    ed = editor(j, { compact: true, onDelete: () => show(newEntry([sc.id])) });
    body.replaceChildren(ed,
      earlier.length ? h('details', { class: 'jr-earlier' }, h('summary', {}, `Earlier entries for this piece (${earlier.length})`),
        h('div', { class: 'list' }, earlier.map(x => entryRow(x, show)))) : null);
  };
  const p = T.floatingPanel('journal', 'Journal', body, { width: 440, onClose: () => ed?.flush() });
  show(start || newEntry([sc.id]));
  // Keyboard and mouse: straight into the text. Touch: focus the panel only, so no on-screen keyboard covers the music.
  const panel = p?.el || body.closest('.fpanel');
  if (matchMedia('(pointer: fine)').matches) body.querySelector('.jr-text')?.focus({ preventScroll: true });
  else if (panel) { panel.tabIndex = -1; panel.focus({ preventScroll: true }); }
}
