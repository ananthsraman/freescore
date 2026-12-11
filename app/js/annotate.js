// Annotation editing: pen (pressure), highlighter, whiteout, eraser, selection (move/copy/recolor/
// make stamp), text, stamps, shapes, ruler, layers, presets, undo/redo. Apple Pencil aware.
import { state, putAnnotations, saveScore, setSetting, uid } from './db.js';
import { cropFor } from './pdf.js';
import { V, show, annRec, redrawAnnotations, updateChrome } from './viewer.js';
import { drawItems, drawItem, STAMPS, STAMP_CATS, STAMP_MAP, drawStamp, hitItem, itemBounds, moveItem, scaleItem, registerCustomStamps, stampName } from './annotate-draw.js';
import { h, icon, btn, menu, toast, sheet, promptDlg, confirmDlg, $, $$, clamp, debounce } from './util.js';

const COLORS = ['#111111', '#1a5fb4', '#c01c28', '#2f9e44', '#e66100', '#9141ac', '#f5c211', '#ffffff'];
const DEFAULT_PRESETS = [
  { t: 'ink', c: '#111111', w: 0.0028, a: 1 }, { t: 'ink', c: '#1a5fb4', w: 0.0028, a: 1 }, { t: 'ink', c: '#c01c28', w: 0.0032, a: 1 },
  { t: 'ink', c: '#2f9e44', w: 0.0025, a: 1 }, { t: 'hl', c: '#f5c211', w: 0.022, a: .38 }, { t: 'hl', c: '#57e389', w: 0.022, a: .35 }, { t: 'hl', c: '#ff7eb6', w: 0.022, a: .35 },
];
const A = { tool: 'ink', color: '#1a5fb4', w: 0.0028, alpha: 1, shape: 'line', stamp: 'f1', stampSize: 0.045, textSize: 0.025, undo: [], redo: [], sel: [], ruler: null, sawPen: false, layer: null, clipboard: null };
const saveQ = new Map();
async function flushNow() { const batch = [...saveQ]; for (const [k, rec] of batch) { if (saveQ.get(k) === rec) saveQ.delete(k); await putAnnotations(rec); } }
const flush = debounce(flushNow, 350);
// Never lose the last stroke: save immediately when the app is backgrounded, switched away from or closed.
document.addEventListener('visibilitychange', () => { if (document.hidden && saveQ.size) flushNow(); });
window.addEventListener('pagehide', () => { if (saveQ.size) flushNow(); });
function persist(rec) { saveQ.set(rec.key, rec); flush(); }

export async function startAnnotating() {
  registerCustomStamps(state.settings.customStamps);
  V.annotating = true;
  if (!state.settings.presets) await setSetting('presets', DEFAULT_PRESETS);
  V.score.layers = V.score.layers?.length ? V.score.layers : [{ id: 'L1', name: 'Markings', visible: true }];
  A.layer = A.layer && V.score.layers.some(l => l.id === A.layer) ? A.layer : V.score.layers[0].id;
  A.undo = []; A.redo = [];
  V.chrome = false;
  V.el.classList.add('chrome-hidden');
  await show();
  buildToolbar();
  const ov = h('div', { class: 'anno-input', style: { position: 'absolute', inset: '0', zIndex: 4, touchAction: 'none' } });
  V.stage.append(ov); A.ov = ov;
  ov.addEventListener('pointerdown', onDown);
  ov.addEventListener('pointermove', onMove);
  ov.addEventListener('pointerup', onUp);
  ov.addEventListener('pointercancel', onUp);
  ov.addEventListener('pointermove', onHover);
}
// A Pencil touching the page in the reader starts annotating, and that same stroke is drawn.
// Until the Pencil lifts, its moves are followed wherever the browser sends them (the page underneath
// received the touch-down), including moves made while the toolbar was opening.
let penStarting = false;
export async function penStart(e) {
  if (V.annotating || penStarting) return;
  // Opening the toolbar moves the page out of its way, so this first stroke is measured against
  // where the page was when the Pencil touched it: the ink lands on the notes the user wrote on.
  const s0 = slotAt(e.clientX, e.clientY);
  if (!s0) return;
  const start = { uid: s0._entry?.uid, rect: s0.getBoundingClientRect() };
  penStarting = true;
  const pid = e.pointerId, early = []; let up = null, live = false;
  // Before the stroke begins every move is kept; after, the overlay's own listener handles moves sent to it.
  // A stored event's coalesced points aren't usable once the browser has delivered it, so copy them now.
  const copy = ev => {
    const pt = x => ({ pointerId: x.pointerId, pointerType: x.pointerType, clientX: x.clientX, clientY: x.clientY, pressure: x.pressure });
    const co = ev.getCoalescedEvents ? ev.getCoalescedEvents().map(pt) : [];
    return { ...pt(ev), getCoalescedEvents: () => co };
  };
  const onMv = ev => { if (ev.pointerId !== pid) return; if (!live) early.push(copy(ev)); else if (ev.target !== A.ov) onMove(ev); };
  const onEnd = ev => {
    if (ev.pointerId !== pid) return;
    if (live) { done(); if (ev.target !== A.ov) onUp(ev); } else up = copy(ev);
  };
  const done = () => { removeEventListener('pointermove', onMv, true); removeEventListener('pointerup', onEnd, true); removeEventListener('pointercancel', onEnd, true); };
  addEventListener('pointermove', onMv, true); addEventListener('pointerup', onEnd, true); addEventListener('pointercancel', onEnd, true);
  try {
    if (!['ink', 'hl', 'white', 'erase', 'shape'].includes(A.tool)) A.tool = 'ink';
    await startAnnotating(); updateChrome();
  } catch (err) { done(); throw err; } finally { penStarting = false; }
  onDown(e, start);
  for (const m of early) onMove(m);
  if (up) { done(); await onUp(up); } else live = true;
}
export async function stopAnnotating() {
  V.annotating = false;
  await flushNow();
  V.reserveTop = V.reserveBottom = 0;
  A.ov?.remove(); A.tb?.remove(); A.ruler?.el.remove(); A.ruler = null; clearSel(); $('.ann-text-input')?.remove();
  V.el.classList.remove('chrome-hidden'); V.chrome = true;
  await show(); updateChrome();
}

// ---------- Toolbar ----------
function buildToolbar() {
  A.tb?.remove();
  const tb = h('div', { class: 'atools' });
  A.tb = tb;
  const tool = (t, ic, label, extra) => {
    const b = h('button', { class: 'tool' + (A.tool === t ? ' on' : ''), title: label, onclick: e => { if (A.tool === t && extra) extra(e.currentTarget); A.tool = t; if (t !== 'select') clearSel(); refreshTb(); } }, icon(ic, 22));
    return b;
  };
  const presets = h('div', { class: 'presets' }, (state.settings.presets || DEFAULT_PRESETS).map((p, i) => {
    const b = h('button', { class: 'preset' + (A.tool === p.t && A.color === p.c && Math.abs(A.w - p.w) < 1e-6 ? ' on' : ''), title: 'Preset — long-press to edit', onclick: () => { A.tool = p.t; A.color = p.c; A.w = p.w; A.alpha = p.a ?? 1; refreshTb(); } },
      h('i', { style: { width: p.t === 'hl' ? '14px' : '6px', height: '26px', background: p.c, opacity: p.t === 'hl' ? .6 : 1, border: p.c === '#ffffff' ? '1px solid #999' : '' } }));
    b.addEventListener('contextmenu', e => { e.preventDefault(); presetMenu(b, i); });
    let t; b.addEventListener('pointerdown', () => t = setTimeout(() => presetMenu(b, i), 550)); b.addEventListener('pointerup', () => clearTimeout(t)); b.addEventListener('pointerleave', () => clearTimeout(t));
    return b;
  }), h('button', { class: 'preset', title: 'Save current as preset', onclick: async () => { await setSetting('presets', [...(state.settings.presets || []), { t: A.tool === 'hl' ? 'hl' : 'ink', c: A.color, w: A.w, a: A.alpha }]); refreshTb(); } }, icon('plus', 16)));
  tb.append(
    presets, h('div', { class: 'vsep' }),
    tool('ink', 'pen', 'Pen'), tool('hl', 'hl', 'Highlighter'), tool('white', 'whiteout', 'Whiteout (paints white over the printed music)'),
    tool('erase', 'eraser', 'Eraser (removes your markings; the printed music stays)'), tool('select', 'select', 'Select: draw a loop around markings, or drag a box'),
    tool('text', 'text', 'Text'), tool('stamp', 'stamp', 'Stamps (tap again for library)', () => stampPicker()), tool('shape', 'shapes', 'Shapes (tap again to choose)', el => shapeMenu(el)),
    h('div', { class: 'vsep' }),
    h('button', { class: 'tool', title: 'Color & size', onclick: e => colorPanel(e.currentTarget) }, h('span', { class: 'swatch', style: { background: A.color } })),
    h('button', { class: 'tool' + (A.ruler ? ' on' : ''), title: 'Ruler', onclick: () => toggleRuler() }, icon('ruler', 22)),
    h('button', { class: 'tool', title: 'Layers', onclick: e => layersPanel(e.currentTarget) }, icon('layers', 22)),
    h('button', { class: 'tool', title: 'Undo', onclick: () => undo() }, icon('undo', 22)),
    h('button', { class: 'tool', title: 'Redo', onclick: () => redo() }, icon('redo', 22)),
    h('button', { class: 'tool', title: 'More', onclick: e => moreMenu(e.currentTarget) }, icon('more', 22)),
    h('div', { class: 'vsep' }),
    h('button', { class: 'tool', title: 'Previous page', onclick: () => turn(-1) }, icon('back', 20)),
    h('button', { class: 'tool', title: 'Next page', onclick: () => turn(1) }, icon('fwd', 20)),
    btn('Done', () => import('./viewer.js').then(v => v.toggleAnnotate()), { class: 'primary sm' }));
  const dock = state.settings.annoDock || (innerWidth <= 560 ? 'bottom' : 'top');
  tb.classList.add('dock-' + dock);
  V.el.append(tb);
  setTimeout(() => { // (not rAF: must also run when the page is in the background)
    if (!V.annotating || A.tb !== tb) return;
    // Room for the toolbar where it actually is (its offset includes the status bar / home indicator inset)
    const r = tb.getBoundingClientRect();
    const top = dock === 'top' ? Math.ceil(r.bottom + 8) : 0, bottom = dock === 'bottom' ? Math.ceil(innerHeight - r.top + 8) : 0;
    if (top !== (V.reserveTop || 0) || bottom !== (V.reserveBottom || 0)) { V.reserveTop = top; V.reserveBottom = bottom; show(); }
  }, 0);
}
function refreshTb() { buildToolbar(); }
async function turn(d) {
  const step = V.mode === 'two' ? 2 : 1;
  const i = clamp(V.page + d * step, V.range[0], V.range[1]);
  if (i === V.page) return;
  V.page = i; clearSel(); await show(false, d);
}
function presetMenu(anchor, i) {
  const p = state.settings.presets[i];
  menu(anchor, [
    { label: 'Use current color & size', icon: 'check', fn: async () => { const a = [...state.settings.presets]; a[i] = { t: A.tool === 'hl' ? 'hl' : 'ink', c: A.color, w: A.w, a: A.alpha }; await setSetting('presets', a); refreshTb(); } },
    { label: 'Move left', icon: 'back', disabled: i === 0, fn: async () => { const a = [...state.settings.presets];[a[i - 1], a[i]] = [a[i], a[i - 1]]; await setSetting('presets', a); refreshTb(); } },
    { label: 'Delete preset', icon: 'trash', danger: true, fn: async () => { const a = [...state.settings.presets]; a.splice(i, 1); await setSetting('presets', a); refreshTb(); } },
  ], { title: 'Preset' });
}
function colorPanel(anchor) {
  const wrap = h('div', { class: 'col gap', style: { padding: '8px', width: '260px' } });
  const draw = () => wrap.replaceChildren(
    h('div', { class: 'row gap wrap' }, COLORS.map(c => h('button', { class: 'swatch' + (A.color === c ? ' on' : ''), style: { background: c }, onclick: () => { A.color = c; if (A.sel.length) recolorSel(c); draw(); refreshTb(); } })),
      h('input', { type: 'color', value: A.color, style: { width: '34px', height: '30px', padding: 0, border: 0 }, oninput: e => { A.color = e.target.value; if (A.sel.length) recolorSel(A.color); } })),
    h('label', { class: 'field' }, 'Line size', h('input', { type: 'range', min: 0.0008, max: A.tool === 'hl' ? 0.05 : 0.015, step: 0.0002, value: A.w, oninput: e => A.w = +e.target.value })),
    h('label', { class: 'field' }, 'Opacity', h('input', { type: 'range', min: 0.1, max: 1, step: 0.05, value: A.alpha, oninput: e => A.alpha = +e.target.value })),
    h('label', { class: 'field' }, 'Stamp size', h('input', { type: 'range', min: 0.015, max: 0.15, step: 0.002, value: A.stampSize, oninput: e => A.stampSize = +e.target.value })),
    h('label', { class: 'field' }, 'Text size', h('input', { type: 'range', min: 0.012, max: 0.08, step: 0.001, value: A.textSize, oninput: e => A.textSize = +e.target.value })),
    h('label', { class: 'row gap small' }, h('input', { type: 'checkbox', checked: state.settings.pencilOnly, onchange: e => setSetting('pencilOnly', e.target.checked) }), 'Only Apple Pencil draws (fingers turn pages)'));
  draw();
  const m = menu(anchor, []); m.append(wrap);
}
function shapeMenu(anchor) {
  const shapes = [['line', 'Line'], ['arrow', 'Arrow'], ['rect', 'Box'], ['ellipse', 'Circle / oval'], ['cresc', 'Crescendo hairpin'], ['decresc', 'Decrescendo hairpin'], ['slur', 'Slur / phrase'], ['bracket', 'Bracket (e.g. 8va)'], ['fillrect', 'Filled box (cover)']];
  menu(anchor, shapes.map(([k, l]) => ({ label: l, checked: A.shape === k, fn: () => { A.shape = k; A.tool = 'shape'; refreshTb(); } })), { title: 'Shapes' });
}
export function stampPicker(startCat) {
  if (startCat) localStorage.setItem("fs.stampcat", startCat);
  let cat = localStorage.getItem('fs.stampcat') || STAMP_CATS[0];
  const body = h('div');
  const draw = () => {
    body.replaceChildren(
      h('div', { class: 'chips', style: { marginBottom: '10px' } }, STAMP_CATS.map(c => h('button', { class: 'chip' + (c === cat ? ' on' : ''), onclick: () => { cat = c; localStorage.setItem('fs.stampcat', c); draw(); } }, c))),
      h('div', { class: 'stamp-grid' }, STAMPS.filter(s => s.cat === cat).map(s => {
        const cv = h('canvas', { width: 88, height: 88 });
        const ctx = cv.getContext('2d'); drawStamp(ctx, s.id, 44, 44, 64, '#111');
        return h('button', { class: A.stamp === s.id ? 'on' : '', 'aria-label': stampName(s), title: stampName(s), onclick: () => { A.stamp = s.id; A.tool = 'stamp'; sh.close(); refreshTb(); } }, cv);
      })),
      h('div', { class: 'row gap', style: { marginTop: '12px' } },
        btn('New text stamp…', async () => { const t = await promptDlg('Stamp text', { placeholder: 'e.g. “listen to oboe”' }); if (t) { const cs = { id: 'c_' + uid(), kind: 'text', text: t, italic: true }; await setSetting('customStamps', [...(state.settings.customStamps || []), cs]); registerCustomStamps([cs]); A.stamp = cs.id; cat = 'Custom'; draw(); } }, { icon: 'plus', class: 'sm' }),
        h('span', { class: 'small muted' }, 'Tip: draw something, select it, and choose “Make Stamp” to create your own.')));
  };
  draw();
  const sh = sheet('Stamps', body);
}

// ---------- Layers ----------
function layersPanel(anchor) {
  const sc = V.score;
  const items = sc.layers.map((l, i) => ({
    label: (l.visible === false ? '◌ ' : '● ') + l.name, checked: A.layer === l.id, fn: () => menu(anchor, [
      { label: 'Make Active', icon: 'check', fn: () => { A.layer = l.id; } },
      { label: l.visible === false ? 'Show' : 'Hide', icon: 'eye', fn: async () => { l.visible = l.visible === false; await saveScore(sc); redrawAnnotations(); } },
      { label: 'Rename', icon: 'text', fn: async () => { const t = await promptDlg('Layer name', { value: l.name }); if (t) { l.name = t; await saveScore(sc); } } },
      { label: 'Move Up', icon: 'up', disabled: i === 0, fn: async () => { [sc.layers[i - 1], sc.layers[i]] = [sc.layers[i], sc.layers[i - 1]]; await saveScore(sc); } },
      { label: 'Merge Into Layer Above', icon: 'layers', disabled: i === 0, fn: async () => { await reassignLayer(l.id, sc.layers[i - 1].id); sc.layers.splice(i, 1); await saveScore(sc); } },
      { label: 'Clear Layer On This Page', icon: 'eraser', fn: () => clearPage(l.id) },
      { label: 'Delete Layer (all pages)', icon: 'trash', danger: true, disabled: sc.layers.length === 1, fn: async () => { if (await confirmDlg(`Delete layer “${l.name}” and its markings on every page?`, { ok: 'Delete', danger: true })) { await reassignLayer(l.id, null); sc.layers.splice(i, 1); A.layer = sc.layers[0].id; await saveScore(sc); redrawAnnotations(); } } },
    ], { title: l.name }),
  }));
  menu(anchor, [...items, '-',
    { label: 'New Layer', icon: 'plus', fn: async () => { const t = await promptDlg('New layer', { placeholder: 'e.g. Bowings, Teacher, Fingerings' }); if (t) { const l = { id: uid('L'), name: t, visible: true }; sc.layers.push(l); A.layer = l.id; await saveScore(sc); } } },
    { label: 'Show All Layers', icon: 'eye', fn: async () => { sc.layers.forEach(l => l.visible = true); await saveScore(sc); redrawAnnotations(); } },
  ], { title: 'Layers' });
}
async function reassignLayer(from, to) {
  const { db } = await import('./db.js');
  const recs = await db.byIndex('annotations', 'scoreId', V.score.id);
  for (const rec of recs) {
    rec.items = to ? rec.items.map(it => it.l === from ? { ...it, l: to } : it) : rec.items.filter(it => it.l !== from);
    await putAnnotations(rec);
    V.anns.set(rec.uid, rec);
  }
  redrawAnnotations();
}

function moreMenu(anchor) {
  menu(anchor, [
    { label: 'Copy All Markings on Page', icon: 'copy', fn: async () => { const e = V.score.pages[V.page]; A.clipboard = structuredClone((await annRec(e)).items); toast(`Copied ${A.clipboard.length} markings`); } },
    { label: 'Paste Markings', icon: 'import', disabled: !A.clipboard, fn: async () => { const e = V.score.pages[V.page]; const rec = await annRec(e); const add = structuredClone(A.clipboard).map(it => ({ ...it, l: A.layer })); rec.items.push(...add); pushUndo({ uid: e.uid, add }); persist(rec); redrawAnnotations(); } },
    { label: 'Clear This Page', icon: 'eraser', danger: true, fn: () => clearPage(null) },
    { label: state.settings.pencilOnly ? 'Let Fingers Draw Too' : 'Only Pencil Draws', icon: 'hand', fn: () => setSetting('pencilOnly', !state.settings.pencilOnly) },
    { label: 'Stamps Library', icon: 'stamp', fn: () => stampPicker() },
    { label: 'Toolbar Position…', icon: 'layers', fn: () => menu(anchor, [['top', 'Top — page moves down to make room'], ['bottom', 'Bottom — page moves up to make room'], ['float', 'Floating over the page (biggest page)']].map(([k, l]) => ({ label: l, icon: (state.settings.annoDock || 'top') === k ? 'check' : null, fn: async () => { await setSetting('annoDock', k); refreshTb(); } })), { title: 'Toolbar position' }) },
  ]);
}
async function clearPage(layerId) {
  const e = V.score.pages[V.page]; const rec = await annRec(e);
  const removed = rec.items.filter(it => !layerId || it.l === layerId);
  if (!removed.length) return;
  rec.items = rec.items.filter(it => !removed.includes(it));
  pushUndo({ uid: e.uid, remove: removed }); persist(rec); redrawAnnotations();
}

// ---------- Undo ----------
function pushUndo(op) { A.undo.push(op); if (A.undo.length > 200) A.undo.shift(); A.redo = []; }
async function applyOp(op, inverse) {
  const e = V.score.pages.find(p => p.uid === op.uid); if (!e) return;
  const rec = await annRec(e);
  const add = inverse ? op.remove : op.add, rem = inverse ? op.add : op.remove;
  if (rem) rec.items = rec.items.filter(it => !rem.includes(it));
  if (add) rec.items.push(...add);
  if (op.move) for (const it of op.move.items) moveItem(it, inverse ? -op.move.dx : op.move.dx, inverse ? -op.move.dy : op.move.dy);
  if (op.recolor) for (const [it, before, after] of op.recolor) it.c = inverse ? before : after;
  if (op.resize) for (const it of op.resize.items) scaleItem(it, op.resize.ox, op.resize.oy, inverse ? 1 / op.resize.k : op.resize.k);
  persist(rec);
  if (V.score.pages[V.page].uid !== op.uid && V.score.pages[V.page + 1]?.uid !== op.uid) { const i = V.score.pages.indexOf(e); V.page = i; await show(); } else redrawAnnotations();
}
export async function undo() { const op = A.undo.pop(); if (!op) return; await applyOp(op, true); A.redo.push(op); clearSel(); }
export async function redo() { const op = A.redo.pop(); if (!op) return; await applyOp(op, false); A.undo.push(op); }

// ---------- Pointer handling ----------
function slotAt(x, y) {
  for (const s of $$('.pageslot', V.layer)) { if (s.style.clipPath) continue; const r = s.getBoundingClientRect(); if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return s; }
  return null;
}
// rect: measure against where the page was on screen at that moment instead of where it is now
function toPage(slot, cx, cy, rect) {
  const r = rect || slot.getBoundingClientRect(); const c = cropFor(V.score, slot._entry);
  return { x: c.x + (cx - r.left) / r.width * c.w, y: c.y + (cy - r.top) / r.height * c.h };
}
function pxPerUnit(slot) { const r = slot.getBoundingClientRect(); const c = cropFor(V.score, slot._entry); return r.width / c.w; }
function aspectOf(slot) { const r = slot.getBoundingClientRect(); const c = cropFor(V.score, slot._entry); return (r.height / c.h) / (r.width / c.w); }

let cur = null; // current gesture
const touches = new Map();
function onDown(e, start = null) {
  if (e.pointerType === 'pen') A.sawPen = true;
  const fingerNav = e.pointerType === 'touch' && state.settings.pencilOnly && A.sawPen;
  if (fingerNav) { touches.set(e.pointerId, { x: e.clientX, y: e.clientY, t: Date.now() }); return; }
  const slot = start ? $$('.pageslot', V.layer).find(s => !s.style.clipPath && s._entry?.uid === start.uid) : slotAt(e.clientX, e.clientY);
  if (!slot) return;
  e.preventDefault();
  try { A.ov.setPointerCapture(e.pointerId); } catch { } // never let a capture failure drop a stroke
  $('.ann-text-input') && commitText();
  const p = toPage(slot, e.clientX, e.clientY, start?.rect);
  const e_ = slot._entry;
  const ann = slot.querySelector('canvas.ann');
  // A stylus's eraser end erases markings for that stroke, whatever tool is selected.
  const eraserTip = e.pointerType === 'pen' && (e.button === 5 || (e.buttons & 32));
  cur = { id: e.pointerId, slot, entry: e_, ann, start: p, last: p, ppu: pxPerUnit(slot), aspect: aspectOf(slot), rect0: start?.rect, tool: eraserTip ? 'erase' : A.tool };
  const t = cur.tool;
  if (t === 'ink' || t === 'hl' || t === 'white') {
    cur.item = { t, c: A.color, w: t === 'white' ? Math.max(A.w * 3, 0.01) : A.w, a: t === 'hl' ? A.alpha * 0.4 + (A.alpha === 1 ? -0.02 : 0) : A.alpha, p: [p.x, p.y, e.pressure || 0.5], l: A.layer };
    if (t === 'hl') cur.item.a = Math.min(A.alpha, .45);
    if (e.pointerType === 'pen' && t === 'ink') cur.item.pr = 1;
    snapshot(cur);
  } else if (t === 'shape') {
    cur.item = { t: A.shape, c: A.color, w: Math.max(A.w, 0.002), a: A.alpha, x1: p.x, y1: p.y, x2: p.x, y2: p.y, l: A.layer };
    snapshot(cur);
  } else if (t === 'stamp') {
    cur.item = { t: 'stamp', s: A.stamp, c: A.color, z: A.stampSize, x: p.x, y: p.y - (e.pointerType === 'touch' ? 0.03 : 0), a: A.alpha, l: A.layer };
    snapshot(cur); drawLive();
  } else if (t === 'erase') {
    cur.removed = []; eraseAt(p);
  } else if (t === 'select') {
    if (A.sel.length && A.selSlot === slot && inSelBounds(p)) { cur.moving = true; cur.dx = 0; cur.dy = 0; }
    else {
      clearSel(); cur.rect = h('div', { class: 'sel-rect' }); V.stage.append(cur.rect);
      cur.lasso = [[e.clientX, e.clientY]];
      cur.lassoSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); cur.lassoSvg.setAttribute('class', 'sel-lasso');
      cur.lassoSvg.append(document.createElementNS('http://www.w3.org/2000/svg', 'polygon')); V.stage.append(cur.lassoSvg);
    }
  } else if (t === 'text') {
    textAt(slot, p);
    cur = null;
  }
}
// If the reader redraws its pages mid-stroke (it does right after a Pencil opens the tools), follow the stroke to the new copy of its page.
function refreshSlot(c) {
  if (c.slot.isConnected) return;
  const same = [...V.stage.querySelectorAll('.pageslot')].find(s => s._entry && c.slot._entry && s._entry.uid === c.slot._entry.uid);
  if (!same) return;
  c.slot = same; c.ann = same.querySelector('canvas.ann'); c.ppu = pxPerUnit(same); c.aspect = aspectOf(same);
}
function onMove(e) {
  if (touches.has(e.pointerId)) return;
  if (!cur || e.pointerId !== cur.id) return;
  refreshSlot(cur);
  let evs = e.getCoalescedEvents ? e.getCoalescedEvents() : null;
  if (!evs || !evs.length) evs = [e]; // some browsers return an empty list
  const t = cur.tool;
  for (const ev of evs) {
    const p = toPage(cur.slot, ev.clientX, ev.clientY, cur.rect0);
    if (cur.item && cur.item.p) {
      const pts = cur.item.p; const lx = pts[pts.length - 3], ly = pts[pts.length - 2];
      if (Math.hypot((p.x - lx) * cur.ppu, (p.y - ly) * cur.ppu * cur.aspect) < 1.2) continue;
      if (A.ruler && t !== 'hl' || (t === 'hl' && A.ruler)) {
        const s = snapToRuler(cur.start, p); cur.item.p = [s.a.x, s.a.y, .5, s.b.x, s.b.y, .5];
      } else pts.push(p.x, p.y, ev.pressure || 0.5);
    } else if (cur.item && 'x1' in cur.item) { let q = p; if (A.ruler) q = snapToRuler(cur.start, p).b; cur.item.x2 = q.x; cur.item.y2 = q.y; }
    else if (cur.item && cur.item.t === 'stamp') { cur.item.x = p.x; cur.item.y = p.y - (e.pointerType === 'touch' ? 0.03 : 0); }
    else if (t === 'erase') eraseAt(p);
    else if (t === 'select') {
      if (cur.moving) {
        const dx = p.x - cur.last.x, dy = p.y - cur.last.y;
        for (const it of A.sel) moveItem(it, dx, dy);
        cur.dx += dx; cur.dy += dy; redrawSlot(cur.slot); drawSelBox();
      } else if (cur.rect) {
        const r = cur.slot.getBoundingClientRect(), sr = V.stage.getBoundingClientRect();
        const x1 = Math.min(e.clientX, cur.sx ?? (cur.sx = e.clientX)), y1 = Math.min(e.clientY, cur.sy ?? (cur.sy = e.clientY));
        const a = toScreen(cur.slot, cur.start);
        Object.assign(cur.rect.style, { left: Math.min(a.x, e.clientX) - sr.left + 'px', top: Math.min(a.y, e.clientY) - sr.top + 'px', width: Math.abs(e.clientX - a.x) + 'px', height: Math.abs(e.clientY - a.y) + 'px' });
        if (cur.lasso) {
          cur.lasso.push([ev.clientX, ev.clientY]);
          const loop = isLoop(cur.lasso);
          cur.rect.style.display = loop ? 'none' : '';
          cur.lassoSvg.style.display = loop ? '' : 'none';
          cur.lassoSvg.firstChild.setAttribute('points', cur.lasso.map(([x, y]) => `${x - sr.left},${y - sr.top}`).join(' '));
        }
      }
    }
    cur.last = p;
  }
  if (cur.item) drawLive();
}
async function onUp(e) {
  if (touches.has(e.pointerId)) {
    const s = touches.get(e.pointerId); touches.delete(e.pointerId);
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) turn(dx < 0 ? 1 : -1);
    return;
  }
  if (!cur || e.pointerId !== cur.id) return;
  refreshSlot(cur);
  const c = cur; cur = null;
  const rec = await annRec(c.entry);
  if (c.item) dropLive(c);
  if (c.item) {
    const it = c.item;
    if ('x1' in it && Math.hypot((it.x2 - it.x1) * c.ppu, (it.y2 - it.y1) * c.ppu * c.aspect) < 4) { redrawSlot(c.slot); return; }
    rec.items.push(it); pushUndo({ uid: c.entry.uid, add: [it] }); persist(rec);
    redrawSlot(c.slot);
  } else if (c.tool === 'erase' && c.removed.length) {
    pushUndo({ uid: c.entry.uid, remove: c.removed }); persist(rec);
  } else if (c.tool === 'select') {
    if (c.moving) { if (c.dx || c.dy) { pushUndo({ uid: c.entry.uid, move: { items: [...A.sel], dx: c.dx, dy: c.dy } }); persist(rec); } }
    else if (c.rect && c.lasso && isLoop(c.lasso)) {
      c.rect.remove(); c.lassoSvg.remove();
      const poly = c.lasso.map(([x, y]) => toPage(c.slot, x, y));
      A.sel = rec.items.filter(it => inLasso(it, poly, c.aspect));
      A.selSlot = c.slot;
      drawSelBox();
    }
    else if (c.rect) {
      c.rect.remove(); c.lassoSvg?.remove();
      const x1 = Math.min(c.start.x, c.last.x), x2 = Math.max(c.start.x, c.last.x), y1 = Math.min(c.start.y, c.last.y), y2 = Math.max(c.start.y, c.last.y);
      const tiny = (x2 - x1) * c.ppu < 6;
      A.sel = rec.items.filter(it => {
        if (tiny) return hitItem(it, c.start.x, c.start.y, 0.015, c.aspect);
        const b = itemBounds(it, c.aspect); return b.x1 < x2 && b.x2 > x1 && b.y1 < y2 && b.y2 > y1;
      });
      A.selSlot = c.slot;
      drawSelBox();
    }
  }
}
function onHover(e) { /* Pencil hover preview could go here */ }

// Live ink goes on a light overlay canvas (cloned position/size of the annotation layer), redrawn at most
// once per frame — no full-page blit per pen sample, so long strokes stay as fast as short ones.
function snapshot(c) {
  c.live?.remove();
  const lv = document.createElement('canvas'); lv.className = 'ann live'; lv.width = c.ann.width; lv.height = c.ann.height;
  lv.style.cssText = c.ann.style.cssText; c.ann.after(lv); c.live = lv;
}
function drawLive() {
  const c = cur; if (!c || c.raf) return;
  c.raf = requestAnimationFrame(() => {
    c.raf = 0; if (!c.live) return;
    const ctx = c.live.getContext('2d');
    const d = c.live.width / c.slot._spec.w;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, c.live.width, c.live.height);
    ctx.setTransform(d, 0, 0, d, 0, 0);
    drawItems(ctx, [c.item], c.slot._spec.w, c.slot._spec.h, cropFor(V.score, c.entry));
  });
}
function dropLive(c) { if (c.raf) cancelAnimationFrame(c.raf); c.raf = 0; const lv = c.live; c.live = null; if (lv) setTimeout(() => lv.remove(), 30); }
async function redrawSlot(slot) {
  const { drawAnnotationsOn } = await import('./viewer.js');
  await drawAnnotationsOn(slot.querySelector('canvas.ann'), slot._entry, slot._spec.w, slot._spec.h);
}
async function eraseAt(p) {
  const rec = await annRec(cur.entry);
  const r = 0.012;
  const hit = rec.items.filter(it => (!it.l || it.l === A.layer || true) && hitItem(it, p.x, p.y, r, cur.aspect));
  if (!hit.length) return;
  rec.items = rec.items.filter(it => !hit.includes(it));
  cur.removed.push(...hit);
  redrawSlot(cur.slot);
}

// ---------- Ruler ----------
function toggleRuler() {
  if (A.ruler) { A.ruler.el.remove(); A.ruler = null; refreshTb(); return; }
  const el = h('div', { class: 'ruler' });
  const R = { el, x: innerWidth * 0.15, y: innerHeight * 0.45, len: innerWidth * 0.7, ang: 0 };
  const place = () => Object.assign(el.style, { left: R.x + 'px', top: (R.y - 32) + 'px', width: R.len + 'px', transform: `rotate(${R.ang}rad)`, transformOrigin: '0 32px' });
  place();
  const ptrs = new Map(); let base = null;
  el.addEventListener('pointerdown', e => { e.stopPropagation(); el.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); base = { R: { ...R }, pts: new Map([...ptrs].map(([k, v]) => [k, { ...v }])) }; });
  el.addEventListener('pointermove', e => {
    if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const ids = [...ptrs.keys()];
    if (ids.length === 1) { const b = base.pts.get(ids[0]); if (!b) return; R.x = base.R.x + e.clientX - b.x; R.y = base.R.y + e.clientY - b.y; }
    else if (ids.length >= 2) {
      const [a0, b0] = [base.pts.get(ids[0]), base.pts.get(ids[1])], [a1, b1] = [ptrs.get(ids[0]), ptrs.get(ids[1])];
      if (!a0 || !b0) return;
      let ang = base.R.ang + Math.atan2(b1.y - a1.y, b1.x - a1.x) - Math.atan2(b0.y - a0.y, b0.x - a0.x);
      for (const s of [0, Math.PI / 4, Math.PI / 2, -Math.PI / 4, -Math.PI / 2, Math.PI]) if (Math.abs(ang - s) < 0.04) ang = s;
      R.ang = ang;
    }
    place();
  });
  const up = e => { ptrs.delete(e.pointerId); base = { R: { ...R }, pts: new Map([...ptrs].map(([k, v]) => [k, { ...v }])) }; };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  V.el.append(el); A.ruler = R; refreshTb();
  toast('Ruler on: lines snap to it. Drag to move, two fingers to rotate.');
}
function snapToRuler(a, b) {
  // project b onto the line through a with the ruler angle (or free line if no ruler)
  const ang = A.ruler ? A.ruler.ang : Math.atan2(b.y - a.y, b.x - a.x);
  const asp = cur ? cur.aspect : 1.3;
  const dx = b.x - a.x, dy = (b.y - a.y) * asp;
  const ux = Math.cos(ang), uy = Math.sin(ang);
  const t = dx * ux + dy * uy;
  return { a, b: { x: a.x + t * ux, y: a.y + (t * uy) / asp } };
}

// ---------- Selection ----------
function toScreen(slot, p) { const r = slot.getBoundingClientRect(); const c = cropFor(V.score, slot._entry); return { x: r.left + (p.x - c.x) / c.w * r.width, y: r.top + (p.y - c.y) / c.h * r.height }; }
function selBounds() {
  const asp = A.selSlot ? aspectOf(A.selSlot) : 1.3;
  let x1 = 1e9, y1 = 1e9, x2 = -1e9, y2 = -1e9;
  for (const it of A.sel) { const b = itemBounds(it, asp); x1 = Math.min(x1, b.x1); y1 = Math.min(y1, b.y1); x2 = Math.max(x2, b.x2); y2 = Math.max(y2, b.y2); }
  return { x1, y1, x2, y2 };
}
function inSelBounds(p) { const b = selBounds(); const m = 0.01; return p.x > b.x1 - m && p.x < b.x2 + m && p.y > b.y1 - m && p.y < b.y2 + m; }
function drawSelBox() {
  $$('.sel-rect.persist, .sel-actions').forEach(e => e.remove());
  if (!A.sel.length) return;
  const b = selBounds(), sr = V.stage.getBoundingClientRect();
  const a = toScreen(A.selSlot, { x: b.x1, y: b.y1 }), z = toScreen(A.selSlot, { x: b.x2, y: b.y2 });
  const box = h('div', { class: 'sel-rect persist', style: { left: a.x - sr.left - 4 + 'px', top: a.y - sr.top - 4 + 'px', width: z.x - a.x + 8 + 'px', height: z.y - a.y + 8 + 'px' } });
  const acts = h('div', { class: 'sel-actions', style: { left: Math.max(8, a.x - sr.left) + 'px', top: Math.max(70, a.y - sr.top - 52) + 'px' } },
    btn('Delete', () => deleteSel(), { icon: 'trash', class: 'sm' }),
    btn('Copy', () => { A.clipboard = structuredClone(A.sel); toast('Copied'); }, { icon: 'copy', class: 'sm' }),
    btn('Duplicate', () => duplicateSel(), { class: 'sm' }),
    btn('Make Stamp', () => selToStamp(), { icon: 'stamp', class: 'sm' }));
  V.stage.append(box, acts);
  let hd = $('.sel-handle');
  if (!hd) { hd = h('div', { class: 'sel-handle', title: 'Drag to resize', 'aria-label': 'Resize selection' }); hd.addEventListener('pointerdown', resizeStart); V.stage.append(hd); }
  Object.assign(hd.style, { left: z.x - sr.left + 4 - 11 + 'px', top: z.y - sr.top + 4 - 11 + 'px' });
}
// Drag the corner handle: the selection scales around its top-left corner, in proportion.
function resizeStart(e) {
  e.preventDefault(); e.stopPropagation();
  const hd = e.currentTarget; try { hd.setPointerCapture(e.pointerId); } catch { }
  const slot = A.selSlot, b = selBounds(), o = toScreen(slot, { x: b.x1, y: b.y1 });
  const d0 = Math.max(12, Math.hypot(e.clientX - o.x, e.clientY - o.y));
  let k = 1;
  const move = ev => {
    if (ev.pointerId !== e.pointerId) return;
    const want = clamp(Math.hypot(ev.clientX - o.x, ev.clientY - o.y) / d0, 0.2, 6);
    for (const it of A.sel) scaleItem(it, b.x1, b.y1, want / k);
    k = want; redrawSlot(slot); drawSelBox();
  };
  const up = async ev => {
    if (ev.pointerId !== e.pointerId) return;
    hd.removeEventListener('pointermove', move); hd.removeEventListener('pointerup', up); hd.removeEventListener('pointercancel', up);
    if (Math.abs(k - 1) < 0.01) return;
    const rec = await annRec(slot._entry);
    pushUndo({ uid: slot._entry.uid, resize: { items: [...A.sel], ox: b.x1, oy: b.y1, k } }); persist(rec);
  };
  hd.addEventListener('pointermove', move); hd.addEventListener('pointerup', up); hd.addEventListener('pointercancel', up);
}
// A drag that encloses an area is a lasso; a mostly straight diagonal drag is a rectangle.
function isLoop(pts) {
  if (pts.length < 8) return false;
  let area = 0, x1 = 1e9, y1 = 1e9, x2 = -1e9, y2 = -1e9;
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
    area += ax * by - bx * ay; x1 = Math.min(x1, ax); y1 = Math.min(y1, ay); x2 = Math.max(x2, ax); y2 = Math.max(y2, ay);
  }
  const box = (x2 - x1) * (y2 - y1);
  return box > 400 && Math.abs(area / 2) / box > 0.25;
}
function inPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
// Hand-drawn strokes count when most of their points are inside; other markings when their middle is.
function inLasso(it, poly, aspect) {
  if (it.p) { let n = 0, k = 0; for (let i = 0; i < it.p.length; i += 3, n++) if (inPoly(it.p[i], it.p[i + 1], poly)) k++; return n > 0 && k / n >= 0.5; }
  const b = itemBounds(it, aspect); return inPoly((b.x1 + b.x2) / 2, (b.y1 + b.y2) / 2, poly);
}
export const __selection = () => A.sel;
function clearSel() { A.sel = []; A.selSlot = null; $$('.sel-rect, .sel-actions, .sel-handle, .sel-lasso').forEach(e => e.remove()); }
async function deleteSel() {
  const rec = await annRec(A.selSlot._entry);
  rec.items = rec.items.filter(it => !A.sel.includes(it));
  pushUndo({ uid: A.selSlot._entry.uid, remove: [...A.sel] }); persist(rec);
  const s = A.selSlot; clearSel(); redrawSlot(s);
}
async function duplicateSel() {
  const rec = await annRec(A.selSlot._entry);
  const copies = structuredClone(A.sel); copies.forEach(it => moveItem(it, 0.02, 0.015));
  rec.items.push(...copies); pushUndo({ uid: A.selSlot._entry.uid, add: copies }); persist(rec);
  A.sel = copies; redrawSlot(A.selSlot); drawSelBox();
}
async function recolorSel(c) {
  const rec = await annRec(A.selSlot._entry);
  pushUndo({ uid: A.selSlot._entry.uid, recolor: A.sel.map(it => [it, it.c, c]) });
  A.sel.forEach(it => it.c = c); persist(rec); redrawSlot(A.selSlot);
}
async function selToStamp() {
  const inks = A.sel.filter(it => it.p);
  if (!inks.length) return toast('Make Stamp works with hand-drawn markings, and none are selected');
  const asp = aspectOf(A.selSlot);
  const b = selBounds(); const size = Math.max(b.x2 - b.x1, (b.y2 - b.y1) * asp);
  const cx = (b.x1 + b.x2) / 2, cy = (b.y1 + b.y2) / 2;
  const strokes = inks.map(it => { const out = []; for (let i = 0; i < it.p.length; i += 3) out.push(+((it.p[i] - cx) / size + .5).toFixed(4), +(((it.p[i + 1] - cy) * asp) / size + .5).toFixed(4)); return out; });
  const name = await promptDlg('Stamp name', { value: 'My stamp' });
  if (!name) return;
  const cs = { id: 'c_' + uid(), kind: 'ink', name, strokes, w: (inks[0].w || .003) / size };
  await setSetting('customStamps', [...(state.settings.customStamps || []), cs]);
  registerCustomStamps([cs]); A.stamp = cs.id;
  toast('Stamp saved to Custom');
}

// ---------- Text ----------
function textAt(slot, p) {
  const sr = V.stage.getBoundingClientRect(); const s = toScreen(slot, p);
  const existing = null;
  const ta = h('textarea', { class: 'ann-text-input', rows: 1, style: { left: s.x - sr.left + 'px', top: s.y - sr.top + 'px', color: A.color, fontSize: Math.max(14, A.textSize * pxPerUnit(slot)) + 'px' } });
  ta._ctx = { slot, p };
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitText(); } if (e.key === 'Escape') ta.remove(); });
  ta.addEventListener('blur', () => setTimeout(commitText, 50));
  V.stage.append(ta); setTimeout(() => ta.focus(), 30);
}
async function commitText() {
  const ta = $('.ann-text-input'); if (!ta) return;
  const v = ta.value.trim(); const { slot, p } = ta._ctx; ta.remove();
  if (!v) return;
  const rec = await annRec(slot._entry);
  const it = { t: 'text', text: v, x: p.x, y: p.y, s: A.textSize, c: A.color, a: A.alpha, i: false, b: false, l: A.layer };
  rec.items.push(it); pushUndo({ uid: slot._entry.uid, add: [it] }); persist(rec); redrawSlot(slot);
}
