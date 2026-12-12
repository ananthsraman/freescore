// Score viewer: page display (single / two-up / half-page / continuous scroll / fit-width),
// page turning (tap, swipe, pedals, keyboard, autoturn), seek strip, bookmarks, links, buttons,
// flags, setlist & folder flow, zoom, display themes, practice tracking.
import { state, saveScore, saveBookmark, getAnnotations, uid, db, notify, setSetting, rememberPlace } from './db.js';
import { ensurePages, pageSize, renderEntry, cropFor, clearRenderCache } from './pdf.js';
import { h, icon, btn, menu, toast, sheet, promptDlg, confirmDlg, $, $$, clamp, fmtDur, debounce, LABEL_COLORS, norm, closeMenus, closeTopSheet, reduceMotion, scrollBehavior } from './util.js';
import { expandSetlist, pushRecent } from './model.js';
import { drawItems } from './annotate-draw.js';
import { drawSpots } from './spots.js';

export const V = { open: false };
const dpr = () => Math.min(window.devicePixelRatio || 1, 3);

// ---------- Open / close ----------
export async function openScore(id, ctx = {}) {
  const score = state.scores.get(id);
  if (!score) return toast('Score not found');
  if (V.open) await closeViewer(true);
  ensurePages(score);
  // Performance mode: only for setlists/lists, only when the user asked for it
  const perform = !!((ctx.setlist || (ctx.list && ctx.list.length > 1)) && (ctx.perform || state.settings.performanceMode));
  Object.assign(V, {
    open: true, score, ctx, page: 0, half: 0, zoom: 1, panX: 0, panY: 0, scrollY: 0,
    sizes: new Map(), anns: new Map(), chrome: !state.settings.stageLock && !perform, perform, stageUnlocked: false, annotating: false, token: 0, linkReturn: null,
    sessionStart: Date.now(), activeMs: 0, lastActive: Date.now(), beatCount: 0, autoscroll: 0,
  });
  // Range (bookmark)
  V.range = [0, score.pages.length - 1];
  if (ctx.bookmark) {
    const b = state.bookmarks.get(ctx.bookmark);
    if (b) { V.bookmark = b; V.range = [clamp(b.start - 1, 0, score.pages.length - 1), clamp(b.end - 1, 0, score.pages.length - 1)]; }
  } else V.bookmark = null;
  V.page = ctx.page != null ? ctx.page : (ctx.bookmark ? V.range[0] : (score.lastPage && score.lastPage < score.pages.length && !ctx.fromStart && !ctx.setlist && !ctx.list ? score.lastPage : V.range[0]));
  V.page = clamp(V.page, V.range[0], V.range[1]);
  // Play list (setlist or folder/list)
  V.playlist = null;
  if (ctx.setlist) {
    const sl = state.setlists.get(ctx.setlist);
    if (sl) { V.playlist = { title: sl.title, items: expandSetlist(sl).map(e => ({ kind: e.kind, scoreId: e.score?.id, bookmarkId: e.bookmark?.id, title: e.title })), index: ctx.index || 0, setlistId: sl.id }; }
  } else if (ctx.list && ctx.list.length > 1) {
    V.playlist = { title: ctx.listTitle || 'List', items: ctx.list.map(i => ({ kind: 'score', scoreId: i, title: state.scores.get(i)?.title })), index: Math.max(0, ctx.list.indexOf(id)) };
  }
  score.openedAt = Date.now(); score.playCount = (score.playCount || 0) + 1;
  saveScore(score); pushRecent('score', id);
  buildDOM();
  // The open score names the tab, history entry and VoiceOver's main area
  V.el.setAttribute('role', 'main'); V.el.setAttribute('aria-label', score.title || 'Score');
  document.title = `${score.title || 'Score'} – Standlight`;
  wakeLock(true);
  await show(true);
  updateChrome();
  setTimeout(() => { if (V.open && !V.annotating && !V.chromePinned) setChrome(false); }, 1600);
  // Per-score metronome tempo
  window.fsCurrentScore = score;
  window.dispatchEvent(new CustomEvent('fs:scoreopen', { detail: { score } }));
}

export async function closeViewer(switching = false) {
  if (!V.open) return;
  if (V.annotating) { const a = await import('./annotate.js'); await a.stopAnnotating(); }
  logSession();
  V.score.lastPage = V.page; await saveScore(V.score);
  stopAutoscroll();
  V.open = false;
  faceTurns(false);
  window.removeEventListener('keydown', onKey, true);
  window.removeEventListener('resize', onResize);
  document.removeEventListener('visibilitychange', onVis);
  $('#viewer')?.remove();
  if (!switching) { document.title = 'Standlight'; document.getElementById('app')?.removeAttribute('inert'); wakeLock(false); clearRenderCache(); window.fsCurrentScore = null; rememberPlace({ reader: null }); window.dispatchEvent(new CustomEvent('fs:scoreclose')); }
}

function logSession() {
  if (!state.settings.trackPractice || !V.score) return;
  const now = Date.now();
  if (!document.hidden) V.activeMs += now - V.lastActive;
  const sec = Math.round(V.activeMs / 1000);
  if (sec >= 15) db.put('sessions', { id: uid('x_'), scoreId: V.score.id, setlistId: V.playlist?.setlistId || null, bookmarkId: V.bookmark?.id || null, start: V.sessionStart, seconds: Math.min(sec, 4 * 3600), day: new Date(V.sessionStart).toISOString().slice(0, 10) });
  V.activeMs = 0; V.lastActive = now; V.sessionStart = now;
}
function onVis() { if (document.hidden) { V.activeMs += Date.now() - V.lastActive; } else { V.lastActive = Date.now(); } faceTurns(!document.hidden); }
// Face-gesture page turns (opt-in): the camera runs only while a score is open and the app is in front
let faceLoaded = false;
export function faceTurns(on) {
  const want = on && V.open && state.settings.faceTurns && state.settings.faceTurns !== 'off';
  if (!want && !faceLoaded) return;
  faceLoaded = true;
  import('./faceturn.js').then(m => want ? m.startFaceTurns(dir => pedalTurn(dir), V.el) : m.stopFaceTurns());
}

let wl = null;
async function wakeLock(on) {
  try {
    if (on && (state.settings.keepAwake || V.perform) && 'wakeLock' in navigator) { wl = await navigator.wakeLock.request('screen'); }
    else if (!on && wl) { await wl.release(); wl = null; }
  } catch { }
}

// ---------- DOM ----------
function buildDOM() {
  const v = h('div', { id: 'viewer', class: 'page-theme-' + (state.settings.pageTheme || 'normal') });
  V.el = v;
  V.stage = h('div', { class: 'stage' });
  V.layer = h('div', { class: 'layer', style: { position: 'absolute', inset: '0', transformOrigin: '0 0' } });
  V.stage.append(V.layer);
  V.topBar = h('div', { class: 'vbar top' });
  V.bottomBar = h('div', { class: 'vbar bottom' });
  V.metroBorder = h('div', { class: 'metro-border' });
  v.append(V.stage, V.metroBorder, V.topBar, V.bottomBar);
  document.body.append(v);
  // The library is hidden behind the reader: keep Tab and screen readers out of it until the score closes
  document.getElementById('app')?.setAttribute('inert', '');
  setupGestures();
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', onVis);
  history.pushState({ viewer: true }, '');
  faceTurns(true);
}
const onResize = debounce(() => { if (V.open) show(); }, 120);
window.addEventListener('popstate', () => { if (V.open && !$('.sheet-wrap')) closeViewer(); });

export function layoutMode() {
  const W = innerWidth, H = innerHeight, s = state.settings;
  if (V.annotating) return V.annoTwo ? 'two' : (s.scrollMode ? 'single' : (isTwoUp() ? 'two' : 'single'));
  if (s.scrollMode) return 'scroll';
  if (s.halfPage && H >= W) return 'half';
  if (isTwoUp()) return 'two';
  return 'single';
}
// Upright (portrait) shows one whole page; turned sideways (landscape) shows a two-page spread, or one page
// fit to width if the player prefers. Rotating the device re-lays out the page by itself (see onResize).
export function isLandscape() { return innerWidth > innerHeight * 1.15 && innerWidth > 700; }
export function displayMode() { const s = state.settings; return s.displayMode === 'fit' && isLandscape() && s.landscape === 'width' ? 'width' : s.displayMode; }
function isTwoUp() { const s = state.settings; if (V.range && V.range[0] === V.range[1]) return false; return s.twoUp === 'always' || (s.twoUp === 'auto' && isLandscape() && displayMode() !== 'width'); }
// A page taller than the screen turns in halves: top half, then bottom half (or a screenful if a half won't fit)
function tallStep(sp) { return sp.h / 2 <= innerHeight * 0.95 ? sp.h / 2 : innerHeight * 0.85; }

async function sizeOf(i) {
  const e = V.score.pages[i];
  if (!e) return { w: 612, h: 792 };
  const k = e.uid + ':' + (e.rot || 0) + ':' + JSON.stringify(cropFor(V.score, e));
  const cache = V.sizes;
  if (cache.has(k)) return cache.get(k);
  const sz = await pageSize(V.score, e).catch(() => null) || { w: 612, h: 792 };
  cache.set(k, sz);
  return sz;
}

// ---------- Rendering ----------
// In the Home Screen app the reader fills the whole screen, including the status bar (clock, battery) and the
// home-indicator strip. Pages are laid out inside those insets so no music sits under them. In a browser tab
// both are 0. The values come from the CSS variables --safe-t / --safe-b (env(safe-area-inset-*)).
// Continuous scroll: space above the first page, below the toolbar when it shows and always below the status bar
const scrollTopPad = chromeOn => (chromeOn ? 70 : 10) + safeInsets().t;
function safeInsets() {
  const p = h('div', { style: { position: 'fixed', visibility: 'hidden', pointerEvents: 'none', paddingTop: 'var(--safe-t)', paddingBottom: 'var(--safe-b)' } });
  document.body.append(p); const cs = getComputedStyle(p);
  const r = { t: parseFloat(cs.paddingTop) || 0, b: parseFloat(cs.paddingBottom) || 0 }; p.remove(); return r;
}
export async function show(first = false, dir = 0) {
  if (!V.open) return;
  const token = ++V.token;
  const mode = layoutMode();
  V.mode = mode;
  V.stage.classList.toggle('scrollmode', mode === 'scroll');
  V.el.className = 'page-theme-' + (state.settings.pageTheme || 'normal') + (V.chrome ? '' : ' chrome-hidden') + (V.perform ? ' perform' : '');
  updateNextHint();
  if (mode === 'scroll') return showScroll(first);
  V.stage.onscroll = null;
  // Space kept clear for the annotation toolbar, so it never covers the music
  const rt = V.annotating ? (V.reserveTop || 0) : 0, rb = V.annotating ? (V.reserveBottom || 0) : 0;
  const si = safeInsets(), top = Math.max(rt, si.t), bottom = Math.max(rb, si.b);
  const W = innerWidth, H = innerHeight - top - bottom;
  V.topInset = top;
  const pad = 0;
  let peekH = 0;
  const specs = [];
  if (mode === 'two') {
    let a = V.page, b = a + 1 <= V.range[1] ? a + 1 : null;
    const sa = await sizeOf(a), sb = b != null ? await sizeOf(b) : sa;
    const scale = Math.min((W / 2) / sa.w, H / sa.h, (W / 2) / sb.w, H / sb.h);
    const wa = sa.w * scale, ha = sa.h * scale, wb = sb.w * scale, hb = sb.h * scale;
    const total = wa + (b != null ? wb : wa);
    const x0 = (W - total) / 2;
    specs.push({ idx: a, x: x0, y: (H - ha) / 2, w: wa, h: ha, scale });
    if (b != null) specs.push({ idx: b, x: x0 + wa, y: (H - hb) / 2, w: wb, h: hb, scale });
  } else {
    const s = await sizeOf(V.page);
    const dm = displayMode(), widthMode = dm === 'width';
    // Next-page preview: keep a strip at the bottom for the first line of the next page
    if (state.settings.nextPreview && mode === 'single' && !V.annotating && V.zoom <= 1 && !widthMode && dm !== 'zoom' && V.page + 1 <= V.range[1]) peekH = Math.round(clamp(H * 0.15, 70, 170));
    let scale = widthMode ? (W - pad * 2) / s.w : Math.min((W - pad * 2) / s.w, (H - peekH - pad * 2) / s.h);
    if (dm === 'zoom') scale = W / s.w * 1.0;
    const w = s.w * scale, hh = s.h * scale;
    const spec = { idx: V.page, x: (W - w) / 2, y: hh <= H - peekH ? (H - peekH - hh) / 2 : 0, w, h: hh, scale, tall: hh > H + 1 };
    if (spec.tall) { V.scrollY = clamp(V.scrollY, 0, hh - H); spec.y = -V.scrollY; } else V.scrollY = 0;
    if (mode === 'half' && V.half === 1 && V.page + 1 <= V.range[1]) {
      const s2 = await sizeOf(V.page + 1);
      specs.push(spec);
      specs.push({ idx: V.page + 1, x: spec.x, y: spec.y, w: spec.w, h: spec.h, scale: Math.min(spec.w / s2.w, spec.h / s2.h), clipTop: true });
    } else specs.push(spec);
  }
  if (top) for (const sp of specs) sp.y += top;
  if (token !== V.token) return;
  // Build new slots, render, then swap (no flicker)
  const slots = await Promise.all(specs.map(sp => buildSlot(sp)));
  const peek = peekH ? await buildPeek(V.page + 1, specs[0], H - peekH + top, peekH).catch(() => null) : null;
  if (token !== V.token) return;
  // Turning: the outgoing page stays underneath (renamed, so taps, markings and tests only ever see the new one)
  // while the new page fades in over it, or both slide a full page width. Instant with Reduce Motion.
  const anim = state.settings.turnAnimation;
  const animate = dir && anim !== 'none' && !first && !reduceMotion();
  const old = animate ? Array.from(V.layer.children).filter(e => e.classList.contains('pageslot')) : [];
  old.forEach(o => { o.className = 'pageslot-old'; });
  V.layer.replaceChildren(...old, ...slots);
  if (peek) V.layer.append(peek);
  if (mode === 'half' && V.half === 1) V.layer.append(h('div', { class: 'half-divider', style: { top: (specs[0].y + specs[0].h / 2) + 'px', left: specs[0].x + 'px', width: specs[0].w + 'px' } }));
  if (animate) {
    const W = V.stage.clientWidth || innerWidth, slide = anim === 'slide', ms = slide ? 220 : 160;
    const ease = slide ? 'cubic-bezier(.2, .7, .2, 1)' : 'ease-out';
    for (const s of slots) s.animate(slide ? [{ transform: `translateX(${dir * W}px)` }, { transform: 'none' }] : [{ opacity: 0 }, { opacity: 1 }], { duration: ms, easing: ease });
    if (slide) for (const o of old) o.animate([{ transform: 'none' }, { transform: `translateX(${-dir * W}px)` }], { duration: ms, easing: ease, fill: 'forwards' });
    setTimeout(() => old.forEach(o => o.remove()), ms + 30);
  }
  applyZoom();
  V.specs = specs;
  drawOverlays();
  updateBottom();
  prefetch();
  window.fsCurrentPage = V.page;
  window.dispatchEvent(new CustomEvent('fs:pagechange', { detail: { page: V.page } }));
  rememberReader();
}
// Remember the open score, page and setlist position, so reopening the app comes back here
function rememberReader() {
  if (!V.open || !V.score) return;
  rememberPlace({ reader: { scoreId: V.score.id, page: V.page, half: V.half || 0, bookmark: V.ctx?.bookmark || null,
    setlist: V.playlist?.setlistId || null, index: V.playlist?.setlistId ? V.playlist.index : null,
    list: !V.playlist?.setlistId && V.ctx?.list ? V.ctx.list : null, listTitle: V.ctx?.listTitle || null, perform: !!V.perform } });
}

// The first line of the next page, shown in a strip under the current one. It isn't a page slot, so taps,
// markings, spots and links ignore it. Blank margin at the top of the next page is skipped.
async function buildPeek(idx, cur, top, ph) {
  const e = V.score.pages[idx]; const s = await sizeOf(idx);
  const w = cur.w, scale = w / s.w, hh = s.h * scale;
  const src = await renderEntry(V.score, e, scale);
  const probe = h('canvas', { width: 120, height: Math.max(1, Math.round(120 * src.height / src.width)) }), pc = probe.getContext('2d', { willReadFrequently: true });
  pc.drawImage(src, 0, 0, probe.width, probe.height);
  const d = pc.getImageData(0, 0, probe.width, probe.height).data; let first = 0;
  for (let y = 0; y < probe.height; y++) { let dark = 0; for (let x = 0; x < probe.width; x++) if (d[(y * probe.width + x) * 4] < 160) dark++; if (dark >= 2) { first = y; break; } }
  const off = clamp(first / probe.height * hh - 6, 0, Math.max(0, hh - ph));
  const k = src.height / hh;
  const pg = h('canvas', { class: 'pg', width: src.width, height: Math.round(ph * k) });
  pg.getContext('2d').drawImage(src, 0, off * k, src.width, ph * k, 0, 0, src.width, Math.round(ph * k));
  const full = document.createElement('canvas'); await drawAnnotationsOn(full, e, w, hh);
  const an = h('canvas', { class: 'ann', width: full.width, height: Math.round(ph * full.height / hh) });
  an.getContext('2d').drawImage(full, 0, off * full.height / hh, full.width, ph * full.height / hh, 0, 0, an.width, an.height);
  return h('div', { class: 'peek', 'data-next': idx, title: 'Next page', style: { left: cur.x + 'px', top: top + 'px', width: w + 'px', height: ph + 'px' } }, pg, an,
    h('span', { class: 'peek-tag' }, 'p.' + (idx + 1 + (V.score.pageOffset || 0)) + ' ›'));
}

async function buildSlot(sp) {
  const e = V.score.pages[sp.idx];
  const slot = h('div', { class: 'pageslot', 'data-idx': sp.idx, style: { left: sp.x + 'px', top: sp.y + 'px', width: sp.w + 'px', height: sp.h + 'px' } });
  if (sp.clipTop) { slot.style.clipPath = 'inset(0 0 50% 0)'; slot.style.boxShadow = 'none'; slot.style.zIndex = 2; }
  const pg = h('canvas', { class: 'pg' }), an = h('canvas', { class: 'ann' });
  slot.append(pg, an);
  slot._spec = sp; slot._entry = e;
  try {
    const src = await renderEntry(V.score, e, sp.scale * (V.zoom > 1.3 ? Math.min(V.zoom, 3) : 1));
    pg.width = src.width; pg.height = src.height;
    pg.getContext('2d').drawImage(src, 0, 0);
  } catch (err) { console.error(err); pg.width = 10; pg.height = 10; }
  await drawAnnotationsOn(an, e, sp.w, sp.h);
  return slot;
}

export async function annRec(e) {
  if (!V.anns.has(e.uid)) V.anns.set(e.uid, await getAnnotations(V.score.id, e.uid));
  return V.anns.get(e.uid);
}
export async function drawAnnotationsOn(canvas, e, w, hh) {
  const rec = await annRec(e);
  const d = dpr();
  canvas.width = Math.round(w * d); canvas.height = Math.round(hh * d);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.clearRect(0, 0, w, hh);
  const vis = new Set((V.score.layers || []).filter(l => l.visible !== false).map(l => l.id));
  drawItems(ctx, rec.items.filter(it => !it.l || vis.has(it.l) || !(V.score.layers || []).some(l => l.id === it.l)), w, hh, cropFor(V.score, e));
}
export async function redrawAnnotations() {
  for (const slot of $$('.pageslot', V.layer)) {
    const sp = slot._spec; if (!sp) continue;
    await drawAnnotationsOn(slot.querySelector('canvas.ann'), slot._entry, sp.w, sp.h);
  }
}

function prefetch() {
  const step = V.mode === 'two' ? 2 : 1;
  const sp = V.specs?.[0]; if (!sp) return;
  for (const k of [step, step + 1, -1]) {
    const i = V.page + k;
    if (i < V.range[0] || i > V.range[1]) continue;
    sizeOf(i).then(s => {
      const scale = V.mode === 'two' ? sp.scale : (sp.w / s.w);
      renderEntry(V.score, V.score.pages[i], scale).catch(() => { });
    });
  }
}

// Continuous vertical scroll mode — the fastest way to fly through a long score
async function showScroll(first) {
  const W = innerWidth;
  const colW = Math.min(W - 16, state.settings.scrollWidth || W - 16);
  const col = h('div', { class: 'scroll-col', style: { width: colW + 'px', paddingTop: scrollTopPad(V.chrome) + 'px', paddingBottom: (160 + safeInsets().b) + 'px' } });
  const slots = [];
  for (let i = V.range[0]; i <= V.range[1]; i++) {
    const s = await sizeOf(i);
    const scale = colW / s.w;
    const slot = h('div', { class: 'pageslot', 'data-idx': i, style: { width: colW + 'px', height: (s.h * scale) + 'px' } }, h('canvas', { class: 'pg' }), h('canvas', { class: 'ann' }), h('div', { class: 'pnum' }, String(i + 1 + (V.score.pageOffset || 0))));
    slot._spec = { idx: i, w: colW, h: s.h * scale, scale }; slot._entry = V.score.pages[i];
    slots.push(slot);
  }
  col.append(...slots);
  V.layer.style.position = 'relative';
  V.layer.replaceChildren(col);
  V.specs = slots.map(s => s._spec);
  const io = new IntersectionObserver(ents => {
    for (const en of ents) {
      const slot = en.target;
      if (en.isIntersecting && !slot._rendered) {
        slot._rendered = true;
        renderEntry(V.score, slot._entry, slot._spec.scale).then(src => {
          const c = slot.querySelector('canvas.pg'); c.width = src.width; c.height = src.height; c.getContext('2d').drawImage(src, 0, 0);
        });
        drawAnnotationsOn(slot.querySelector('canvas.ann'), slot._entry, slot._spec.w, slot._spec.h);
      }
    }
  }, { root: V.stage, rootMargin: '1200px 0px' });
  slots.forEach(s => io.observe(s));
  V.io && V.io.disconnect(); V.io = io;
  const target = slots[V.page - V.range[0]];
  if (target) V.stage.scrollTop = target.offsetTop - scrollTopPad(V.chrome);
  V.stage.onscroll = () => {
    const y = V.stage.scrollTop + innerHeight * 0.35;
    let cur = V.range[0];
    for (const s of slots) { if (s.offsetTop <= y) cur = +s.dataset.idx; else break; }
    if (cur !== V.page) { V.page = cur; window.fsCurrentPage = cur; updateBottom(true); window.dispatchEvent(new CustomEvent('fs:pagechange', { detail: { page: V.page } })); rememberReader(); }
  };
  drawOverlays();
  updateBottom();
}

// ---------- Overlays: links, buttons, metronome border ----------
function slotFor(idx) { return $$('.pageslot', V.layer).find(s => +s.dataset.idx === idx && !s.style.clipPath) || $$('.pageslot', V.layer).find(s => +s.dataset.idx === idx); }
function drawOverlays() {
  $$('.link-dot, .spot-box', V.layer).forEach(e => e.remove());
  const sc = V.score;
  for (const slot of $$('.pageslot', V.layer)) {
    const e = slot._entry, sp = slot._spec; if (!e) continue;
    const c = cropFor(sc, e);
    const pos = (x, y) => ({ left: ((x - c.x) / c.w * 100) + '%', top: ((y - c.y) / c.h * 100) + '%' });
    for (const L of sc.links || []) {
      if (L.from.uid !== e.uid) continue;
      const toIdx = sc.pages.findIndex(p => p.uid === L.to.uid);
      const d = h('div', { class: 'link-dot', style: pos(L.from.x, L.from.y), title: 'Jump' }, L.label || (toIdx >= 0 ? String(toIdx + 1 + (sc.pageOffset || 0)) : '?'));
      d.addEventListener('pointerdown', ev => ev.stopPropagation());
      d.addEventListener('click', ev => { ev.stopPropagation(); followLink(L); });
      slot.append(d);
    }
    drawSpots(slot, sc, e, c);
    for (const B of sc.buttons || []) {
      if (B.uid !== e.uid) continue;
      const d = h('div', { class: 'link-dot btnact', style: pos(B.x, B.y), title: B.action?.type }, B.label || '▶');
      d.addEventListener('pointerdown', ev => ev.stopPropagation());
      d.addEventListener('click', ev => { ev.stopPropagation(); runButton(B); });
      slot.append(d);
    }
  }
}
// Rehearsal marks: letters the user tapped on the page (score.marks). Matching ignores case and a leading "letter"/"go to".
export function findMark(sc, q) {
  const k = String(q || '').trim().replace(/^(go\s*to\s*)?(letter|mark|rehearsal(\s*mark)?|reh\.?)\s*/i, '').trim().toLowerCase();
  return k ? (sc.marks || []).find(m => m.label.toLowerCase() === k && sc.pages.some(p => p.uid === m.uid)) || null : null;
}
export function jumpToMark(m) {
  const sc = V.score; const idx = sc.pages.findIndex(p => p.uid === m.uid); if (idx < 0) return false;
  // a bookmark or practice loop shouldn't block a jump the user asked for
  if (idx < V.range[0] || idx > V.range[1]) { V.range = [0, sc.pages.length - 1]; V.bookmark = null; V.bottomBar._built = false; }
  followLink({ to: { uid: m.uid, x: m.x, y: m.y } }, 'Letter ' + m.label);
  return true;
}
function followLink(L, what) {
  const sc = V.score;
  const toIdx = sc.pages.findIndex(p => p.uid === L.to.uid);
  if (toIdx < 0) return;
  V.linkReturn = { page: V.page, half: V.half };
  return goPage(toIdx, 0).then(() => {
    const slot = slotFor(toIdx); if (!slot) return;
    const c = cropFor(sc, slot._entry);
    // scroll target into view in tall mode
    if (slot._spec.tall) { V.scrollY = clamp(((L.to.y - c.y) / c.h) * slot._spec.h - innerHeight * 0.3, 0, slot._spec.h - innerHeight); show(); }
    setTimeout(() => { const s2 = slotFor(toIdx); s2 && s2.append(h('div', { class: 'link-target', style: { left: ((L.to.x - c.x) / c.w * 100) + '%', top: ((L.to.y - c.y) / c.h * 100) + '%' } })); }, 60);
    showReturnBanner(what);
  });
}
function showReturnBanner(what = 'Jumped by link') {
  $('.vbanner', V.el)?.remove();
  if (!V.linkReturn) return;
  const b = h('div', { class: 'vbanner' }, icon('link', 16), h('span', { class: 'small' }, what),
    btn('Go back', () => { const r = V.linkReturn; V.linkReturn = null; b.remove(); goPage(r.page, 0); }, { class: 'sm' }),
    btn('×', () => { V.linkReturn = null; b.remove(); }, { class: 'sm ghost' }));
  V.el.append(b);
  setTimeout(() => b.remove(), 8000);
}
async function runButton(B) {
  const a = B.action || {};
  const T = await import('./tools.js');
  switch (a.type) {
    case 'page': goPage(clamp((a.page || 1) - 1, V.range[0], V.range[1])); break;
    case 'score': openScore(a.scoreId); break;
    case 'bookmark': { const b = state.bookmarks.get(a.bookmarkId); b && openScore(b.scoreId, { bookmark: b.id }); break; }
    case 'metronome': T.metronomeCommand(a.cmd || 'toggle', a.bpm); break;
    case 'audio': T.openTool('audio', { score: V.score, autoplay: true }); break;
    case 'drone': T.openTool('drone', { note: a.note }); break;
    case 'tuner': T.openTool('tuner'); break;
    case 'url': import('./util.js').then(u => u.safeOpen(a.url)); break;
    case 'next': next(); break;
    default: toast(B.label || 'Button');
  }
}

// ---------- Navigation ----------
export async function goPage(i, dir = 0) {
  i = clamp(i, V.range[0], V.range[1]);
  if (state.settings.scrollMode && V.mode === 'scroll') {
    V.page = i;
    const slot = slotFor(i); if (slot) V.stage.scrollTo({ top: slot.offsetTop - scrollTopPad(V.chrome), behavior: Math.abs(dir) > 0 ? scrollBehavior() : 'auto' });
    updateBottom(); return;
  }
  V.page = i; V.half = 0; V.scrollY = dir < 0 ? 1e9 : 0;
  V.zoom = 1; V.panX = V.panY = 0;
  await show(false, dir);
}
export async function next() {
  if (V.annotating) return;
  const mode = V.mode;
  V.beatCount = 0;
  if (mode === 'scroll') { V.stage.scrollBy({ top: innerHeight * 0.82, behavior: scrollBehavior() }); maybeAdvanceAtEnd(); return; }
  const sp = V.specs?.[0];
  if (sp && sp.tall && V.scrollY < sp.h - innerHeight - 2) { V.scrollY = Math.min(sp.h - innerHeight, V.scrollY + tallStep(sp)); return show(false, 0); }
  if (mode === 'half') {
    if (V.half === 0 && V.page < V.range[1]) { V.half = 1; return show(false, 0); }
    if (V.half === 1) { V.half = 0; V.page++; return show(false, 1); }
  }
  const step = mode === 'two' ? 2 : 1;
  if (V.page + step <= V.range[1]) return goPage(V.page + step, 1);
  if (mode === 'two' && V.page + 1 <= V.range[1]) return goPage(V.page + 1, 1);
  if (leaveBookmark(1)) return goPage(V.page + 1, 1);
  return nextItem();
}
// A bookmark (e.g. one movement of a book) shouldn't trap you: outside a setlist, turning past its last
// page simply carries on into the rest of the book (a forScore complaint).
function leaveBookmark(dir) {
  if (!V.bookmark || V.playlist) return false;
  const all = [0, V.score.pages.length - 1];
  if (dir > 0 ? V.range[1] >= all[1] : V.range[0] <= all[0]) return false;
  V.range = all; V.bookmark = null; V.bottomBar._built = false; toast('Continuing in the full book', 1400); updateChrome();
  return true;
}
export async function prev() {
  if (V.annotating) return;
  const mode = V.mode;
  V.beatCount = 0;
  if (mode === 'scroll') { V.stage.scrollBy({ top: -innerHeight * 0.82, behavior: scrollBehavior() }); return; }
  const sp = V.specs?.[0];
  if (sp && sp.tall && V.scrollY > 2) { V.scrollY = Math.max(0, V.scrollY - tallStep(sp)); return show(false, 0); }
  if (mode === 'half') {
    if (V.half === 1) { V.half = 0; return show(false, 0); }
    if (V.page > V.range[0]) { V.page--; V.half = 1; return show(false, -1); }
  }
  const step = mode === 'two' ? 2 : 1;
  if (V.page - step >= V.range[0]) return goPage(V.page - step, -1);
  if (V.page > V.range[0]) return goPage(V.range[0], -1);
  if (leaveBookmark(-1)) return goPage(V.page - 1, -1);
  return prevItem();
}
function maybeAdvanceAtEnd() {
  const st = V.stage;
  if (st.scrollTop + st.clientHeight >= st.scrollHeight - 4) {
    if (V._endTap) { V._endTap = false; nextItem(); } else { V._endTap = true; if (V.playlist) say('End of score — turn again for next'); }
  } else V._endTap = false;
}
async function nextItem() {
  const pl = V.playlist;
  if (!pl) { flashEdge(1); return; }
  let i = pl.index + 1;
  while (i < pl.items.length && pl.items[i].kind === 'placeholder') { say('Next: ' + pl.items[i].title, 3000); i++; }
  if (i >= pl.items.length) { say('End of ' + pl.title); flashEdge(1); return; }
  const it = pl.items[i];
  const keep = { ...V.ctx, index: i, page: undefined, bookmark: it.bookmarkId, fromStart: true };
  if (pl.setlistId) keep.setlist = pl.setlistId; else keep.list = pl.items.map(x => x.scoreId);
  await openScore(it.scoreId, keep);
  say(`${i + 1}/${pl.items.length} · ${it.title}`, 1500);
}
async function prevItem() {
  const pl = V.playlist;
  if (!pl || pl.index <= 0) { flashEdge(-1); return; }
  let i = pl.index - 1;
  while (i > 0 && pl.items[i].kind === 'placeholder') i--;
  const it = pl.items[i]; if (it.kind === 'placeholder') return;
  const keep = { ...V.ctx, index: i, bookmark: it.bookmarkId };
  if (pl.setlistId) keep.setlist = pl.setlistId; else keep.list = pl.items.map(x => x.scoreId);
  const s = state.scores.get(it.scoreId);
  const b = it.bookmarkId && state.bookmarks.get(it.bookmarkId);
  keep.page = b ? b.end - 1 : (ensurePages(s).length - 1);
  await openScore(it.scoreId, keep);
}
function flashEdge(dir) {
  const f = h('div', { class: 'turn-flash', style: { background: `linear-gradient(${dir > 0 ? 270 : 90}deg, rgba(43,76,126,.22), transparent 30%)` } });
  V.el.append(f); setTimeout(() => f.remove(), 260);
}

// ---------- Gestures ----------
function setupGestures() {
  const st = V.stage;
  const pts = new Map();
  let start = null, pinch = null, lastTap = 0, moved = false;
  st.addEventListener('pointerdown', e => {
    if (V.annotating) return;
    if (e.pointerType === 'pen' && state.settings.pencilAnnotates !== false && !stageLocked()) { import('./annotate.js').then(a => a.penStart(e)); return; }
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) { start = { x: e.clientX, y: e.clientY, t: Date.now(), sy: V.scrollY, px: V.panX, py: V.panY }; moved = false; clearTimeout(V._lpT); if (stageLocked()) V._lpT = setTimeout(() => { if (!moved && start) { start = null; unlockStage(); } }, 700); }
    if (pts.size === 2 && !stageLocked()) {
      const [a, b] = [...pts.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: V.zoom, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, px: V.panX, py: V.panY };
    }
  });
  st.addEventListener('pointermove', e => {
    if (V.annotating || !pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pts.size === 2 && V.mode !== 'scroll') {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const z = clamp(pinch.z * d / pinch.d, 1, 5);
      const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      V.panX = cx - (pinch.cx - pinch.px) * (z / pinch.z);
      V.panY = cy - (pinch.cy - pinch.py) * (z / pinch.z);
      V.zoom = z; moved = true; applyZoom();
      return;
    }
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (Math.hypot(dx, dy) > 8) { moved = true; clearTimeout(V._lpT); }
    if (V.zoom > 1.01 && pts.size === 1) { V.panX = start.px + dx; V.panY = start.py + dy; applyZoom(); return; }
    const sp = V.specs?.[0];
    if (sp && sp.tall && V.mode !== 'scroll' && Math.abs(dy) > Math.abs(dx)) {
      V.scrollY = clamp(start.sy - dy, 0, sp.h - innerHeight);
      $$('.pageslot', V.layer).forEach(s => s.style.top = ((V.topInset || 0) - V.scrollY) + 'px');
    }
  });
  const end = e => {
    if (V.annotating) return;
    const had = pts.has(e.pointerId);
    pts.delete(e.pointerId);
    clearTimeout(V._lpT);
    if (pinch && pts.size < 2) { pinch = null; if (V.zoom < 1.05) { V.zoom = 1; V.panX = V.panY = 0; applyZoom(); } else if (V.zoom > 1.3) rerenderSharp(); start = null; return; }
    if (!had || !start || pts.size) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y, dt = Date.now() - start.t;
    const s0 = start; start = null;
    if (V.zoom > 1.01) { if (!moved && Date.now() - lastTap < 300) { V.zoom = 1; V.panX = V.panY = 0; applyZoom(); show(); } lastTap = Date.now(); return; }
    if (V.mode === 'scroll') { if (!moved) tapAction(e.clientX, e.clientY, true); return; }
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4 && dt < 600) { dx < 0 ? next() : prev(); return; }
    const sp = V.specs?.[0];
    if (sp && sp.tall && Math.abs(dy) > 10) { show(); return; }
    if (!moved) {
      const now = Date.now();
      const zone = zoneOf(e.clientX, e.clientY);
      if (zone === 'center' && stageLocked()) { stageHint(); return; }
      if (zone === 'center' && now - lastTap < 300) { lastTap = 0; clearTimeout(V._tapT); displayOptions(); return; }
      lastTap = now;
      if (zone === 'center') { V._tapT = setTimeout(() => toggleChrome(), 260); }
      else tapAction(e.clientX, e.clientY);
    }
  };
  st.addEventListener('pointerup', end);
  st.addEventListener('pointercancel', e => { pts.delete(e.pointerId); pinch = null; start = null; });
  st.addEventListener('wheel', e => {
    if (V.mode === 'scroll' || V.annotating) return;
    e.preventDefault();
    if (e.ctrlKey) { V.zoom = clamp(V.zoom * (1 - e.deltaY / 200), 1, 5); applyZoom(); return; }
    const sp = V.specs?.[0];
    if (sp && sp.tall) { V.scrollY = clamp(V.scrollY + e.deltaY, 0, sp.h - innerHeight); $$('.pageslot', V.layer).forEach(s => s.style.top = ((V.topInset || 0) - V.scrollY) + 'px'); if (V.scrollY > 0 && V.scrollY < sp.h - innerHeight) return; }
    clearTimeout(V._wheelT);
    if (!V._wheelLock && Math.abs(e.deltaY) > 25) { V._wheelLock = true; e.deltaY > 0 ? next() : prev(); }
    V._wheelT = setTimeout(() => V._wheelLock = false, 260);
  }, { passive: false });
}
function zoneOf(x, y) {
  const W = innerWidth, H = innerHeight;
  if (state.settings.tapZones === 'off') return 'center';
  if (state.settings.tapZones === 'thirds') {
    if (x < W * 0.3) return 'prev';
    if (x > W * 0.7 || y > H * 0.7) return 'next';
    return 'center';
  }
  if (x < W * 0.33) return 'prev';
  if (x > W * 0.67) return 'next';
  return 'center';
}
function stageLocked() { return !!(state.settings.stageLock || V.perform) && !V.stageUnlocked; }
// In performance mode messages stay quiet; the next-piece hint on the last page replaces them.
function say(...a) { if (!V.perform) toast(...a); }
// Performance mode: on the last page of a piece, a small corner hint names what comes next (placeholders included).
export function nextHintText() {
  const pl = V.playlist; if (!pl) return '';
  const lastShown = V.mode === 'two' ? V.page + 1 >= V.range[1] : V.page >= V.range[1];
  if (!lastShown) return '';
  const rest = pl.items.slice(pl.index + 1); if (!rest.length) return 'Last piece';
  const k = rest.findIndex(x => x.kind !== 'placeholder');
  const names = (k < 0 ? rest : rest.slice(0, k + 1)).map(x => x.title);
  return 'Next: ' + names.join(' → ');
}
function updateNextHint() {
  $('.next-hint', V.el)?.remove();
  if (!V.perform || V.mode === 'scroll') return;
  const t = nextHintText(); if (t) V.el.append(h('div', { class: 'next-hint', role: 'status' }, t));
}
function stageHint() {
  let el = $('.stage-hint', V.el);
  if (!el) { el = h('div', { class: 'stage-hint' }, icon('lock', 16), 'Stage lock — press and hold to unlock'); V.el.append(el); }
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
}
function unlockStage() {
  V.stageUnlocked = true; setChrome(true); toast('Unlocked for 30 seconds', 1800);
  clearTimeout(V._relock); V._relock = setTimeout(() => { V.stageUnlocked = false; setChrome(false); }, 30000);
}
function tapAction(x, y, scrollMode = false) {
  const z = zoneOf(x, y);
  if (z === 'center' && stageLocked()) return stageHint();
  if (scrollMode && z === 'center') return toggleChrome();
  if (z === 'prev') prev(); else if (z === 'next') next(); else toggleChrome();
}
function applyZoom() {
  if (V.zoom <= 1.001) { V.layer.style.transform = ''; return; }
  V.layer.style.transform = `translate(${V.panX}px, ${V.panY}px) scale(${V.zoom})`;
}
const rerenderSharp = debounce(async () => {
  // re-render the visible pages at zoomed resolution for crisp notes
  for (const slot of $$('.pageslot', V.layer)) {
    const sp = slot._spec; if (!sp) continue;
    const src = await renderEntry(V.score, slot._entry, sp.scale * Math.min(V.zoom, 3));
    const c = slot.querySelector('canvas.pg'); c.width = src.width; c.height = src.height; c.getContext('2d').drawImage(src, 0, 0);
  }
}, 250);

// ---------- Keyboard & pedals (Bluetooth page turners send arrow/page keys; MIDI pedals come through midi.js) ----------
// Double-turn guard: some pedals bounce, so a second press this soon is ignored. Works the same for keys and MIDI.
export function pedalTurn(dir) {
  if (!V.open) return false;
  const gap = state.settings.pedalDebounce ?? 350, now = performance.now();
  if (now - (V.lastPedal || 0) < gap) return false;
  V.lastPedal = now;
  dir === 'next' ? next() : prev(); return true;
}
function onKey(e) {
  if (!V.open) return;
  // A sheet over the reader: Escape closes the nearest menu, else the top sheet (even from its search box);
  // Enter or Space on a focusable row works like a button. Page-turn keys don't reach the score underneath.
  if ($('.sheet-wrap:not(.closing)')) {
    if (e.key === 'Escape') { e.preventDefault(); $('.popmenu') ? closeMenus() : closeTopSheet(); }
    else if ((e.key === 'Enter' || e.key === ' ') && e.target?.getAttribute?.('role') === 'button' && e.target.tagName !== 'BUTTON' && !e.repeat) { e.preventDefault(); e.target.click(); }
    return;
  }
  if (e.target.matches && e.target.matches('input, textarea, select, [contenteditable]')) return;
  // Escape closes the nearest thing first (a menu, then a floating tool panel); the score itself closes last
  if (e.key === 'Escape' && $('.popmenu')) { e.preventDefault(); closeMenus(); return; }
  if (e.key === 'Escape' && $('.fpanel:not(.min)')) { e.preventDefault(); import('./tools.js').then(t => t.closeTopPanel()); return; }
  const k = e.key;
  const pk = state.settings.pedalKeys || {};
  const isNext = (pk.next || []).includes(k), isPrev = (pk.prev || []).includes(k);
  if (isNext || isPrev) {
    e.preventDefault();
    if (!e.repeat) pedalTurn(isNext ? 'next' : 'prev');
    return;
  }
  const map = {
    Escape: () => V.annotating ? import('./annotate.js').then(a => a.stopAnnotating()) : closeViewer(),
    Home: () => goPage(V.range[0], -1), End: () => goPage(V.range[1], 1),
    b: () => quickBookmark(), f: () => toggleFlag(), a: () => toggleAnnotate(), m: () => import('./tools.js').then(t => t.metronomeCommand('toggle')),
    t: () => import('./tools.js').then(t => t.openTool('tuner')), g: () => goToPageDlg(), o: () => pageOverview(), d: () => displayOptions(), n: () => nextItem(), p: () => prevItem(),
    s: () => setSetting('scrollMode', !state.settings.scrollMode).then(() => show()), h: () => setSetting('halfPage', !state.settings.halfPage).then(() => show()),
    j: () => quickSwitcher(), i: () => importFromReader(),
    '?': () => shortcutsSheet(),
  };
  if (stageLocked() && !['Home', 'End', 'n', 'p', 'm'].includes(k)) { if (k.length === 1) stageHint(); return; }
  if (!e.metaKey && !e.ctrlKey && map[k]) { e.preventDefault(); map[k](); }
  if ((e.metaKey || e.ctrlKey) && k === 'z') { import('./annotate.js').then(a => e.shiftKey ? a.redo() : a.undo()); e.preventDefault(); }
}

// ---------- Chrome (top & bottom bars) ----------
function toggleChrome() { setChrome(!V.chrome); }
function setChrome(on) {
  V.chrome = on;
  V.el.classList.toggle('chrome-hidden', !on);
  if (V.mode === 'scroll') { const col = $('.scroll-col', V.layer); if (col) col.style.paddingTop = scrollTopPad(on) + 'px'; }
  if (on) { updateChrome(); updateBottom(); }
}
export function updateChrome() {
  const sc = V.score, pl = V.playlist;
  const isBm = state.bookmarks && [...state.bookmarks.values()].some(b => b.scoreId === sc.id && V.page >= b.start - 1 && V.page <= b.end - 1);
  const flagged = (sc.flags || []).some(f => (f.uid || f) === sc.pages[V.page]?.uid);
  V.topBar.replaceChildren(
    btn('Close', () => closeViewer(), { icon: 'back', iconOnly: true, class: 'ghost' }),
    btn('Library', e => libraryMenu(e.currentTarget), { icon: 'library', iconOnly: true, class: 'ghost narrow-hide' }),
    btn('Bookmarks', e => bookmarksMenu(e.currentTarget), { icon: 'bookmark', iconOnly: true, class: 'ghost' + (isBm ? ' on' : '') }),
    pl ? btn(`${pl.index + 1}/${pl.items.length}`, e => playlistMenu(e.currentTarget), { icon: 'setlist', class: 'sm ghost setpos', title: 'Setlist position' }) : null,
    relatedOf(sc).length ? btn('Related', e => relatedMenu(e.currentTarget), { icon: 'copy', class: 'sm ghost related', title: 'Switch to a related part or score' }) : null,
    h('div', { class: 'vtitle', onclick: () => import('./library.js').then(l => l.editScore(sc)) },
      h('div', { class: 't ellipsis' }, V.bookmark ? `${V.bookmark.title}` : sc.title),
      h('div', { class: 'c ellipsis' }, V.bookmark ? sc.title : (sc.composers || []).join(', ') + (sc.key ? ' · ' + sc.key : ''))),
    btn('Flag page', () => toggleFlag(), { icon: 'flag', iconOnly: true, class: 'ghost narrow-hide' + (flagged ? ' on' : '') }),
    btn('Annotate', () => toggleAnnotate(), { icon: 'pen', iconOnly: true, class: 'ghost' + (V.annotating ? ' on' : '') }),
    btn('Metronome', () => import('./tools.js').then(t => t.openTool('metronome', { score: sc })), { icon: 'metronome', iconOnly: true, class: 'ghost narrow-hide' }),
    btn('Audio tools', e => menu(e.currentTarget, [
      { label: 'Metronome', icon: 'metronome', hint: 'M', fn: () => import('./tools.js').then(t => t.openTool('metronome', { score: sc })) },
      { label: 'Tuner', icon: 'tuner', hint: 'T', fn: () => import('./tools.js').then(t => t.openTool('tuner')) },
      { label: 'Drone', icon: 'drone', fn: () => import('./tools.js').then(t => t.openTool('drone', { score: sc })) },
      { label: 'Piano / Pitch Pipe', icon: 'piano', fn: () => import('./tools.js').then(t => t.openTool('piano')) },
      { label: 'Audio Tracks', icon: 'music', fn: () => import('./tools.js').then(t => t.openTool('audio', { score: sc })) },
      { label: 'Takes (Record Yourself)…', icon: 'mic', fn: () => import('./takes.js').then(m => m.openTakes(sc)) },
      { label: 'Journal Entry…', icon: 'book', fn: () => import('./journal.js').then(m => m.openJournalPanel(sc)) },
      { label: 'Reference Video', icon: 'play', fn: () => import('./discover.js').then(d => d.openVideo(sc)) },
      { label: 'Practice Timer', icon: 'clock', fn: () => import('./tools.js').then(t => t.openTool('timer', { score: sc })) },
    ]), { icon: 'tuner', iconOnly: true, class: 'ghost' }),
    btn('Display', () => displayOptions(), { icon: 'display', iconOnly: true, class: 'ghost' }),
    btn('Tools', e => toolsMenu(e.currentTarget), { icon: 'more', iconOnly: true, class: 'ghost' }));
}

// Bottom: thumbnail seek strip + scrubber with live preview — fast page navigation
let thumbQueue = [], thumbBusy = false;
function updateBottom(light = false) {
  if (!V.open) return;
  const sc = V.score, n = V.range[1] - V.range[0] + 1;
  const off = sc.pageOffset || 0;
  if (!V.bottomBar._built || V.bottomBar._for !== sc.id + ':' + V.range.join('-')) {
    V.bottomBar._built = true; V.bottomBar._for = sc.id + ':' + V.range.join('-');
    const strip = h('div', { class: 'seek' });
    const bms = [...state.bookmarks.values()].filter(b => b.scoreId === sc.id);
    for (let i = V.range[0]; i <= V.range[1]; i++) {
      const e = sc.pages[i];
      const bm = bms.find(b => b.start - 1 === i);
      const fl = (sc.flags || []).some(f => (f.uid || f) === e.uid);
      // VoiceOver: a button named by page number, plus bookmark title and flag (the visible label shows only one of them)
      const name = [`Page ${i + 1 + off}`, bm ? bm.title : '', fl ? 'flagged' : ''].filter(Boolean).join(', ');
      const cell = h('div', { class: 'sp', 'data-i': i, role: 'button', tabindex: '-1', 'aria-label': name, onclick: () => goPage(i, i > V.page ? 1 : -1) },
        h('div', { class: 'im' }, h('canvas'), bm ? h('div', { class: 'bmk', title: bm.title }) : null, fl ? h('div', { class: 'flg' }, '⚑') : null),
        h('div', { class: 'ellipsis' }, bm ? bm.title : String(i + 1 + off)));
      strip.append(cell);
    }
    const io = new IntersectionObserver(ents => ents.forEach(en => { if (en.isIntersecting && !en.target._t) { en.target._t = 1; queueThumb(en.target); } }), { root: strip, rootMargin: '300px' });
    $$('.sp', strip).forEach(c => io.observe(c));
    const range = h('input', { type: 'range', min: V.range[0], max: V.range[1], value: V.page, step: 1, 'aria-label': 'Page' });
    const label = h('span', { class: 'pg' });
    let pop = null;
    range.addEventListener('input', () => {
      const i = +range.value;
      label.textContent = `${i + 1 + off} / ${sc.pages.length + off}`;
      const bm = bms.find(b => i >= b.start - 1 && i <= b.end - 1);
      if (!pop) { pop = h('div', { class: 'scrub-pop' }, h('canvas'), h('div', { class: 'small' })); V.el.append(pop); }
      pop.lastChild.textContent = `Page ${i + 1 + off}` + (bm ? ' · ' + bm.title : '');
      previewInto(pop.firstChild, i);
    });
    range.addEventListener('change', () => { pop && pop.remove(); pop = null; goPage(+range.value); });
    V.bottomBar.replaceChildren(strip, h('div', { class: 'scrub' },
      btn('Previous page', () => prev(), { icon: 'back', iconOnly: true, class: 'ghost' }),
      range, label,
      btn('Go to page', () => goToPageDlg(), { icon: 'search', iconOnly: true, class: 'ghost' }),
      btn('All pages', () => pageOverview(), { icon: 'grid', iconOnly: true, class: 'ghost' }),
      btn('Next page', () => next(), { icon: 'fwd', iconOnly: true, class: 'ghost' })));
    V.strip = strip; V.range_ = range; V.label_ = label;
  }
  V.range_.value = V.page;
  const shown = V.mode === 'two' && V.page + 1 <= V.range[1] ? `${V.page + 1 + off}–${V.page + 2 + off}` : `${V.page + 1 + off}`;
  V.label_.textContent = `${shown} / ${sc.pages.length + off}`;
  announcePage(sc, shown, off);
  $$('.sp', V.strip).forEach(c => { const on = +c.dataset.i === V.page || (V.mode === 'two' && +c.dataset.i === V.page + 1); c.classList.toggle('cur', on); if (on) c.setAttribute('aria-current', 'page'); else c.removeAttribute('aria-current'); });
  const cur = $(`.sp[data-i="${V.page}"]`, V.strip);
  if (cur && V.chrome) { const s = V.strip; const target = cur.offsetLeft - s.clientWidth / 2 + 23; if (Math.abs(s.scrollLeft - target) > 40) s.scrollLeft = target; }
}
// VoiceOver hears each page turn (pedal, swipe, keys) without looking: "Page 3 of 6, Allemande".
// The viewer is rebuilt for every score, so the first call (opening) only creates the live region.
function announcePage(sc, shown, off) {
  const viewer = document.getElementById('viewer'); if (!viewer) return;
  let live = viewer.querySelector('.sr-live');
  if (!live) { live = h('div', { class: 'sr-live', role: 'status', 'aria-live': 'polite' }); live.dataset.said = shown; viewer.append(live); return; }
  if (live.dataset.said === shown) return;
  live.dataset.said = shown;
  const bm = [...state.bookmarks.values()].find(b => b.scoreId === sc.id && b.start - 1 === V.page);
  live.textContent = `Page ${shown} of ${sc.pages.length + off}` + (bm ? `, ${bm.title}` : '');
}
function queueThumb(cell) { thumbQueue.push(cell); pumpThumbs(); }
async function pumpThumbs() {
  if (thumbBusy) return; thumbBusy = true;
  while (thumbQueue.length && V.open) {
    const cell = thumbQueue.shift();
    const i = +cell.dataset.i;
    try { await previewInto(cell.querySelector('canvas'), i, 46); } catch { }
  }
  thumbBusy = false;
}
const thumbCache = new Map();
async function previewInto(canvas, i, width = 160) {
  const e = V.score.pages[i]; if (!e) return;
  const key = V.score.id + e.uid + width + (e.rot || 0);
  let src = thumbCache.get(key);
  if (!src) {
    const { renderSmall } = await import('./pdf.js');
    src = await renderSmall(V.score, e, width * 2, 480); // 2x for Retina; rendered large and shrunk so staff lines don't merge
    thumbCache.set(key, src);
    if (thumbCache.size > 400) thumbCache.delete(thumbCache.keys().next().value);
  }
  canvas.width = src.width; canvas.height = src.height; canvas.getContext('2d').drawImage(src, 0, 0);
}

// Full-screen grid of every page: fastest way around a 300-page book. Bookmarks become section headers.
export function pageOverview() {
  const sc = V.score, off = sc.pageOffset || 0;
  const bms = [...state.bookmarks.values()].filter(b => b.scoreId === sc.id).sort((a, b) => a.start - b.start);
  const flags = new Set((sc.flags || []).map(f => f.uid || f));
  const grid = h('div', { class: 'ov-grid' });
  const io = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting && !en.target._t) { en.target._t = 1; previewInto(en.target.querySelector('canvas'), +en.target.dataset.i, 150).catch(() => { }); } }), { rootMargin: '400px' });
  let sh;
  for (let i = V.range[0]; i <= V.range[1]; i++) {
    const starts = bms.filter(b => b.start - 1 === i);
    for (const b of starts) grid.append(h('div', { class: 'ov-sec' }, icon('bookmark', 14), b.title, h('span', { class: 'muted small' }, b.end > b.start ? ` pp. ${b.start + off}–${b.end + off}` : '')));
    const cur = i === V.page || (V.mode === 'two' && i === V.page + 1);
    const name = [`Page ${i + 1 + off}`, flags.has(sc.pages[i].uid) ? 'flagged' : ''].filter(Boolean).join(', '); // VoiceOver: buttons in Tab order (Enter/Space open the page)
    const cell = h('div', { class: 'ov-cell' + (cur ? ' cur' : ''), 'data-i': i, role: 'button', tabindex: '0', 'aria-label': name, 'aria-current': cur ? 'page' : null, onclick: () => { sh.close(); goPage(i, i > V.page ? 1 : -1); } },
      h('div', { class: 'im' }, h('canvas'), flags.has(sc.pages[i].uid) ? h('div', { class: 'flg' }, '⚑') : null),
      h('div', { class: 'small' }, String(i + 1 + off)));
    grid.append(cell); io.observe(cell);
  }
  sh = sheet(`${sc.title} — ${V.range[1] - V.range[0] + 1} pages`, grid, { size: 'large', onClose: () => io.disconnect() });
  setTimeout(() => { const c = grid.querySelector('.cur'); c?.scrollIntoView({ block: 'center' }); c?.focus({ preventScroll: true }); }, 50);
}

// ---------- Related scores (part ↔ full score ↔ piano reduction) ----------
export function relatedOf(sc) { return (sc.related || []).map(id => state.scores.get(id)).filter(s => s && !s.deletedAt); }
function relatedMenu(anchor) {
  const sc = V.score;
  menu(anchor, relatedOf(sc).map(r => ({ label: r.title, icon: 'music', hint: r.relLabel || '', fn: () => switchToRelated(r) })), { title: 'Switch to' });
}
async function switchToRelated(r) {
  const sc = V.score;
  // Land in the same place: same bookmark title if both have it, else the same fraction of the piece.
  const here = [...state.bookmarks.values()].find(b => b.scoreId === sc.id && V.page >= b.start - 1 && V.page <= b.end - 1);
  const twin = here && [...state.bookmarks.values()].find(b => b.scoreId === r.id && norm(b.title).replace(/^.*?—\s*/, '') === norm(here.title).replace(/^.*?—\s*/, ''));
  ensurePages(r);
  const frac = sc.pages.length > 1 ? V.page / (sc.pages.length - 1) : 0;
  const page = twin ? twin.start - 1 : Math.round(frac * Math.max(0, r.pages.length - 1));
  const ctx = { ...V.ctx, page }; delete ctx.bookmark;
  await openScore(r.id, ctx);
  toast(twin ? `${r.title} · ${twin.title}` : `${r.title} · p.${page + 1}`, 1800);
}

function goToPageDlg() {
  const marks = (V.score.marks || []).map(m => m.label);
  promptDlg('Go to', { placeholder: `Page 1 – ${V.score.pages.length + (V.score.pageOffset || 0)}${marks.length ? ', a letter (e.g. ' + marks[Math.min(1, marks.length - 1)] + ')' : ''}, or a bookmark name`, ok: 'Go', suggestions: marks, pick: true }).then(v => {
    if (!v) return;
    const m = findMark(V.score, v); if (m) return jumpToMark(m);
    const n = parseInt(v, 10);
    if (!isNaN(n)) return goPage(n - 1 - (V.score.pageOffset || 0));
    const b = [...state.bookmarks.values()].find(b => b.scoreId === V.score.id && b.title.toLowerCase().includes(v.toLowerCase()));
    if (b) goPage(b.start - 1); else toast('No such bookmark');
  });
}

// ---------- Menus ----------
// Import from inside the reader: the new score opens right away; the score you were in stays in Recent.
export function importFromReader() {
  import('./library.js').then(L => L.importSheet('', { beforeLeave: () => closeViewer(), onImported: sc => openImported(sc) }));
}
export async function openImported(scores) {
  const s = (scores || []).find(Boolean); if (!s) return;
  await openScore(s.id);
  if (scores.length > 1) toast(`Opened ${s.title}. The other ${scores.length - 1} are in the Library.`);
}
function libraryMenu(anchor) {
  const recent = (state.settings.recent || []).map(r => state.scores.get(r.id)).filter(s => s && !s.deletedAt && s.id !== V.score.id).slice(0, 10);
  menu(anchor, [
    { label: 'Back to Library', icon: 'library', fn: () => closeViewer() },
    { label: 'Search Library…', icon: 'search', fn: () => quickSwitcher() },
    { label: 'Import Music…', icon: 'import', fn: () => importFromReader() },
    ...(recent.length ? ['-', ...recent.map(s => ({ label: s.title, icon: 'music', fn: () => openScore(s.id) }))] : []),
  ], { title: recent.length ? 'Recent' : 'Library' });
}
export function quickSwitcher() {
  const input = h('input', { type: 'search', placeholder: 'Jump to any score, bookmark or setlist…' });
  const list = h('div', { class: 'list', style: { marginTop: '10px' } });
  const draw = async () => {
    const M = await import('./model.js');
    // Nothing typed yet: the scores opened most recently (not the one already open)
    if (!input.value.trim()) {
      const here = V.open ? V.score?.id : null;
      const recent = (state.settings.recent || []).map(x => state.scores.get(x.id)).filter(s => s && !s.deletedAt && s.id !== here).slice(0, 10);
      list.replaceChildren(...(recent.length ? [h('div', { class: 'group-title' }, 'Recent')] : []),
        ...recent.map(s => h('div', { class: 'lrow', onclick: () => { sh.close(); openScore(s.id); } }, icon('music', 18), h('div', { class: 'grow' }, h('div', { class: 'ttl' }, s.title), h('div', { class: 'sub' }, s.path)))));
      return;
    }
    const r = M.search(input.value);
    const rows = [
      ...r.scores.slice(0, 30).map(s => h('div', { class: 'lrow', onclick: () => { sh.close(); openScore(s.id); } }, icon('music', 18), h('div', { class: 'grow' }, h('div', { class: 'ttl' }, s.title), h('div', { class: 'sub' }, s.path)))),
      ...r.bookmarks.slice(0, 15).map(b => h('div', { class: 'lrow', onclick: () => { sh.close(); openScore(b.scoreId, { bookmark: b.id }); } }, icon('bookmark', 18), h('div', { class: 'grow ttl' }, b.title))),
      ...r.setlists.slice(0, 10).map(sl => h('div', { class: 'lrow', onclick: () => { sh.close(); import('./library.js').then(l => l.playSetlist(sl)); } }, icon('setlist', 18), h('div', { class: 'grow ttl' }, sl.title))),
    ];
    list.replaceChildren(...rows);
  };
  input.addEventListener('input', debounce(draw, 100));
  // Enter in the search box opens the first result
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); list.querySelector('.lrow')?.click(); } });
  const sh = sheet('Jump To', h('div', {}, input, list,
    h('div', { class: 'lrow', style: { marginTop: '6px' }, onclick: () => { sh.close(); importFromReader(); } }, icon('import', 18), h('div', { class: 'grow ttl' }, 'Import new music…'))));
  draw();
  setTimeout(() => input.focus(), 50);
}
function playlistMenu(anchor) {
  const pl = V.playlist;
  menu(anchor, pl.items.map((it, i) => ({
    label: `${i + 1}. ${it.title}`, icon: it.kind === 'placeholder' ? 'text' : it.kind === 'bookmark' ? 'bookmark' : 'music', checked: i === pl.index,
    disabled: it.kind === 'placeholder',
    fn: () => { const keep = { ...V.ctx, index: i, bookmark: it.bookmarkId, page: undefined, fromStart: true }; if (pl.setlistId) keep.setlist = pl.setlistId; else keep.list = pl.items.map(x => x.scoreId); openScore(it.scoreId, keep); },
  })), { title: pl.title });
}

function bookmarksMenu(anchor) {
  const sc = V.score;
  const bms = [...state.bookmarks.values()].filter(b => b.scoreId === sc.id).sort((a, b) => a.start - b.start);
  const outline = sc.outline || [];
  menu(anchor, [
    { label: 'Bookmark This Page', icon: 'plus', hint: 'B', fn: () => quickBookmark() },
    { label: 'Bookmark a Range…', icon: 'bookmark', fn: () => newBookmarkDlg() },
    V.bookmark ? { label: 'Show Whole Score', icon: 'book', fn: () => { V.bookmark = null; V.range = [0, sc.pages.length - 1]; V.bottomBar._built = false; show(); updateChrome(); } } : null,
    bms.length ? '-' : null,
    ...bms.map(b => ({ label: b.title, hint: b.start === b.end ? `p.${b.start + (sc.pageOffset || 0)}` : `${b.start + (sc.pageOffset || 0)}–${b.end + (sc.pageOffset || 0)}`, icon: 'bookmark', checked: V.page >= b.start - 1 && V.page <= b.end - 1, fn: () => { if (V.bookmark) { V.range = [0, sc.pages.length - 1]; V.bookmark = null; V.bottomBar._built = false; } goPage(b.start - 1); updateChrome(); } })),
    outline.length ? '-' : null,
    ...outline.slice(0, 40).map(o => ({ label: o.title, icon: 'list', hint: 'p.' + (o.page + 1), fn: () => goPage(o.page) })),
    bms.length ? '-' : null,
    bms.length ? { label: 'Manage Bookmarks…', icon: 'settings', fn: () => manageBookmarks() } : null,
  ], { title: 'Bookmarks' });
}
// ---------- Keyboard shortcuts sheet (? key, or … › Keyboard Shortcuts). Same list as docs/USER_GUIDE.md ----------
const SHORTCUTS = [
  ['→ ↓ Page Down Space', 'Next page (pedals)'], ['← ↑ Page Up', 'Previous page'], ['Home / End', 'First / last page'],
  ['B', 'Bookmark this page'], ['F', 'Flag this page'], ['A', 'Annotate'], ['⌘Z / ⇧⌘Z', 'Undo / redo ink'],
  ['M', 'Start or stop the metronome'], ['T', 'Tuner'], ['G', 'Go to page…'], ['O', 'Page overview'], ['D', 'Display options'],
  ['N / P', 'Next / previous piece in a setlist'], ['S', 'Continuous scrolling on or off'], ['H', 'Half-page turns on or off'],
  ['J', 'Jump to another score…'], ['I', 'Import music…'],
  ['Escape', 'Close the nearest menu or panel, then the score'], ['?', 'This list'],
];
export function shortcutsSheet() {
  const rows = SHORTCUTS.map(([k, d]) => h('div', { class: 'kb-row' }, h('span', { class: 'k' }, h('kbd', {}, k)), h('span', {}, d)));
  sheet('Keyboard Shortcuts', h('div', { class: 'kb-list' }, ...rows,
    h('p', { class: 'small muted' }, 'With Stage Lock on, only page turns, Home, End, N, P and M work. Other pedal keys can be learned in Settings › Page Turning.')), { size: 'small' });
}
async function quickBookmark() {
  const sc = V.score;
  const n = [...state.bookmarks.values()].filter(b => b.scoreId === sc.id).length + 1;
  const title = await promptDlg('Bookmark page ' + (V.page + 1 + (sc.pageOffset || 0)), { value: `${sc.title} — p.${V.page + 1 + (sc.pageOffset || 0)}`, ok: 'Add', suggestions: ['Mvt. I', 'Mvt. II', 'Mvt. III', 'Cadenza', 'Excerpt ' + n, 'Etude No. ' + n, 'Coda'] });
  if (!title) return;
  const b = { id: uid('b_'), scoreId: sc.id, title, start: V.page + 1, end: V.page + 1, path: '', createdAt: Date.now() };
  await saveBookmark(b);
  toast('Bookmarked', 2500, { label: 'Set end page', fn: () => editBookmark(b) });
  V.bottomBar._built = false; updateBottom(); updateChrome();
}
function newBookmarkDlg() {
  const sc = V.score;
  editBookmark({ id: uid('b_'), scoreId: sc.id, title: '', start: V.page + 1, end: Math.min(sc.pages.length, V.page + 1), path: '', createdAt: Date.now(), _new: true });
}
export function editBookmark(b) {
  const sc = state.scores.get(b.scoreId);
  const t = h('input', { type: 'text', value: b.title, placeholder: 'e.g. Mvt. II — Adagio' });
  const s1 = h('input', { type: 'number', value: b.start, min: 1, max: sc.pages.length });
  const s2 = h('input', { type: 'number', value: b.end, min: 1, max: sc.pages.length });
  const comp = h('input', { type: 'text', value: (b.composers || []).join(', '), placeholder: 'optional' });
  const bpm = h('input', { type: 'number', value: b.bpm || '', placeholder: 'optional' });
  const sh = sheet(b._new ? 'New Bookmark' : 'Edit Bookmark', h('div', { class: 'dlg' },
    h('label', { class: 'field' }, 'Title', t),
    h('div', { class: 'row gap' }, h('label', { class: 'field grow' }, 'First page (PDF page #)', s1), h('label', { class: 'field grow' }, 'Last page', s2)),
    h('div', { class: 'row gap' }, h('label', { class: 'field grow' }, 'Composer', comp), h('label', { class: 'field grow' }, 'Tempo (BPM)', bpm)),
    h('div', { class: 'row gap' }, h('span', { class: 'small muted' }, 'Color'), ...Object.entries(LABEL_COLORS).map(([n, c]) => h('button', { class: 'swatch' + (b.color === c ? ' on' : ''), style: { background: c }, onclick: e => { b.color = c; $$('.swatch', sh.body).forEach(x => x.classList.remove('on')); e.target.classList.add('on'); } })))),
    { right: btn('Save', async () => {
      const st = clamp(+s1.value || 1, 1, sc.pages.length), en = clamp(+s2.value || st, st, sc.pages.length);
      Object.assign(b, { title: t.value.trim() || `${sc.title} pp.${st}–${en}`, start: st, end: en, composers: comp.value.split(',').map(x => x.trim()).filter(Boolean), bpm: +bpm.value || 0 });
      delete b._new; await saveBookmark(b); sh.close();
      if (V.open) { V.bottomBar._built = false; updateBottom(); }
    }, { class: 'primary-text' }) });
  setTimeout(() => t.focus(), 50);
}
function manageBookmarks() {
  const sc = V.score;
  const draw = () => [...state.bookmarks.values()].filter(b => b.scoreId === sc.id).sort((a, b) => a.start - b.start).map(b => h('div', { class: 'lrow' },
    icon('bookmark', 18), h('div', { class: 'grow' }, h('div', { class: 'ttl' }, b.title), h('div', { class: 'sub' }, `pages ${b.start}–${b.end}`)),
    btn('Edit', () => { sh.close(); editBookmark(b); }, { class: 'sm' }),
    btn('Delete', async () => { state.bookmarks.delete(b.id); await db.del('bookmarks', b.id); notify('bookmarks'); list.replaceChildren(...draw()); V.bottomBar._built = false; updateBottom(); }, { class: 'sm danger' })));
  const list = h('div', { class: 'list' }, draw());
  const sh = sheet('Bookmarks', h('div', { class: 'dlg' }, list,
    btn('Import table of contents (CSV: title,start,end)', async () => {
      const { pickFiles } = await import('./util.js'); const [f] = await pickFiles({ accept: '.csv,.tsv,.txt', multiple: false }); if (!f) return;
      const { parseCSV } = await import('./importer.js');
      for (const r of parseCSV(await f.text())) { const st = parseInt(r[1]); if (!st) continue; await saveBookmark({ id: uid('b_'), scoreId: sc.id, title: r[0], start: st, end: parseInt(r[2]) || st, createdAt: Date.now() }); }
      list.replaceChildren(...draw()); V.bottomBar._built = false; updateBottom();
    }, { class: 'sm', icon: 'import' })));
}

async function toggleFlag() {
  const sc = V.score, u = sc.pages[V.page].uid;
  sc.flags = sc.flags || [];
  const i = sc.flags.findIndex(f => (f.uid || f) === u);
  if (i >= 0) { sc.flags.splice(i, 1); toast('Flag removed'); }
  else { sc.flags.push({ uid: u, at: Date.now() }); toast('Page flagged ⚑'); }
  await saveScore(sc);
  V.bottomBar._built = false; updateBottom(); updateChrome();
}

export async function toggleAnnotate() {
  const a = await import('./annotate.js');
  if (V.annotating) await a.stopAnnotating(); else await a.startAnnotating();
  updateChrome();
}

function toolsMenu(anchor) {
  const sc = V.score;
  // In a very narrow window (Slide Over) these top-bar buttons are hidden, so they move into this menu
  const hidden = l => { const b = V.topBar.querySelector(`button[aria-label="${l}"]`); return b && !b.offsetParent; };
  const flagged = (sc.flags || []).some(f => (f.uid || f) === sc.pages[V.page]?.uid);
  const narrow = [
    hidden('Library') ? { label: 'Search Library…', icon: 'search', fn: () => quickSwitcher() } : null,
    hidden('Flag page') ? { label: flagged ? 'Unflag Page' : 'Flag Page', icon: 'flag', hint: 'F', fn: () => toggleFlag() } : null,
    hidden('Metronome') ? { label: 'Metronome', icon: 'metronome', hint: 'M', fn: () => import('./tools.js').then(t => t.openTool('metronome', { score: sc })) } : null,
  ].filter(Boolean);
  menu(anchor, [
    ...narrow, ...(narrow.length ? ['-'] : []),
    { label: 'Score Info', icon: 'info', fn: () => import('./library.js').then(l => l.editScore(sc)) },
    { label: 'Keyboard Shortcuts', icon: 'text', hint: '?', fn: () => shortcutsSheet() },
    { label: 'Annotate', icon: 'pen', hint: 'A', fn: () => toggleAnnotate() },
    { label: 'Links (repeats & jumps)', icon: 'link', fn: () => import('./links.js').then(m => m.linksEditor()) },
    { label: 'Rehearsal Marks', icon: 'text', hint: (sc.marks || []).length ? (sc.marks || []).map(m => m.label).slice(0, 6).join(' ') : 'tap the letters', fn: () => import('./links.js').then(m => m.marksEditor()) },
    { label: 'Buttons (tap actions)', icon: 'circle', fn: () => import('./links.js').then(m => m.buttonsEditor()) },
    { label: 'Rearrange Pages', icon: 'pages', fn: async () => { const m = await import('./pages.js'); m.pageManager(sc, () => { V.sizes.clear(); V.bottomBar._built = false; V.range = [0, sc.pages.length - 1]; show(); }); } },
    { label: 'Crop & Margins', icon: 'crop', fn: async () => { const m = await import('./pages.js'); m.cropEditor(sc, V.page, () => { V.sizes.clear(); thumbCache.clear(); V.bottomBar._built = false; show(); }); } },
    { label: 'Mark Practice Spot', icon: 'target', hint: 'box a hard passage', fn: () => import('./spots.js').then(m => m.markSpot()) },
    { label: 'Random Practice Spot', icon: 'zap', fn: () => import('./spots.js').then(m => m.randomSpot()) },
    sc.spots?.length ? { label: state.settings.hideSpots ? 'Show Practice Spots' : 'Hide Practice Spots', icon: 'eye', fn: () => setSetting('hideSpots', !state.settings.hideSpots).then(() => drawOverlays()) } : null,
    { label: 'Autoturn (beats per page)', icon: 'metronome', fn: () => autoturnEditor() },
    { label: V.autoscroll ? 'Stop Auto-scroll' : 'Auto-scroll (teleprompter)', icon: 'scroll', fn: () => V.autoscroll ? stopAutoscroll() : startAutoscroll() },
    { label: 'Practice Loop: this page', icon: 'rotate', fn: () => { V.range = [V.page, V.page]; V.bottomBar._built = false; show(); toast('Looping this page — open Bookmarks › Show Whole Score to exit'); } },
    '-',
    { label: 'Add to Setlist…', icon: 'setlist', fn: () => import('./library.js').then(l => l.addScoresToSetlist([sc.id])) },
    { label: 'Transpose for…', icon: 'music', fn: () => import('./library.js').then(l => l.transposeDialog(sc)) },
    { label: 'Share / Export…', icon: 'share', fn: () => import('./export.js').then(m => m.exportScoreSheet(sc)) },
    { label: 'Print', icon: 'export', fn: () => import('./export.js').then(m => m.printScore(sc)) },
    { label: 'Pin as Hub', icon: 'pin', fn: () => import('./library.js').then(l => l.pin({ type: 'score', ref: sc.id, title: sc.title })) },
    { label: 'Jump to Another Score…', icon: 'search', fn: () => quickSwitcher() },
    { label: 'Import Music…', icon: 'import', fn: () => importFromReader() },
  ], { title: 'Tools' });
}

// ---------- Display options ----------
export function displayOptions() {
  const s = state.settings;
  const set = async (k, v) => { await setSetting(k, v); clearRenderCache(); V.sizes.clear(); V.bottomBar._built = false; show(); draw(); };
  const body = h('div');
  const seg = (k, opts) => h('div', { class: 'seg' }, opts.map(([v, l, ic]) => h('button', { class: s[k] === v ? 'on' : '', onclick: () => set(k, v) }, ic ? icon(ic, 16) : null, l)));
  const tog = (k, label, sub) => h('label', { class: 'gi' }, h('div', { class: 'grow' }, label, sub ? h('div', { class: 'small muted' }, sub) : null), h('input', { type: 'checkbox', checked: !!s[k], onchange: e => set(k, e.target.checked) }));
  const draw = () => body.replaceChildren(
    h('div', { class: 'group-title' }, 'Layout'),
    h('div', { class: 'group' },
      h('div', { class: 'gi' }, h('div', { class: 'grow' }, 'Page fit'), seg('displayMode', [['fit', 'Whole page'], ['width', 'Fit width'], ['zoom', 'Zoomed']])),
      h('div', { class: 'gi' }, h('div', { class: 'grow' }, 'Turned sideways', h('div', { class: 'small muted' }, 'Upright shows one whole page')), seg('landscape', [['spread', 'Two pages'], ['width', 'One page, fit width']])),
      h('div', { class: 'gi' }, h('div', { class: 'grow' }, 'Two pages side by side'), seg('twoUp', [['auto', 'In landscape'], ['always', 'Always'], ['never', 'Never']])),
      tog('halfPage', 'Half-page turns', 'Portrait: turn the top half first so you can see ahead'),
      tog('nextPreview', 'Next-page preview', 'One page at a time: the first line of the next page sits under the current one'),
      tog('scrollMode', 'Continuous vertical scroll', 'Fly through long scores with a flick; tap bottom/right to scroll a screen')),
    h('div', { class: 'group-title' }, 'Page appearance'),
    h('div', { class: 'group' }, h('div', { class: 'gi' }, seg('pageTheme', [['normal', 'Normal'], ['sepia', 'Sepia'], ['night', 'Night'], ['contrast', 'High contrast'], ['dim', 'Dim']]))),
    h('div', { class: 'group-title' }, 'Turning'),
    h('div', { class: 'group' },
      h('div', { class: 'gi' }, h('div', { class: 'grow' }, 'Tap zones'), seg('tapZones', [['sides', 'Left / right'], ['thirds', 'Left / right+bottom']])),
      h('div', { class: 'gi' }, h('div', { class: 'grow' }, 'Animation'), seg('turnAnimation', [['none', 'None'], ['fade', 'Fade'], ['slide', 'Slide']])),
      tog('keepAwake', 'Keep screen awake'),
      V.playlist ? h('label', { class: 'gi' }, h('div', { class: 'grow' }, 'Performance mode', h('div', { class: 'small muted' }, 'For this setlist: Stage Lock, screen kept awake, no messages or practice overlays, and the next piece shown on the last page.')),
        h('input', { type: 'checkbox', class: 'switch', checked: !!V.perform, onchange: async e => { V.perform = e.target.checked; V.ctx.perform = V.perform; V.stageUnlocked = false; await setSetting('performanceMode', V.perform); if (V.perform) { wakeLock(true); import('./util.js').then(u => u.closeTopSheet()); setChrome(false); } show(); } })) : null,
      h('label', { class: 'gi' }, h('div', { class: 'grow' }, 'Stage lock', h('div', { class: 'small muted' }, 'For performances: taps, swipes and pedals still turn pages, but menus, markings, zoom and accidental closing are locked. Press and hold the page to unlock.')),
        h('input', { type: 'checkbox', class: 'switch', checked: !!s.stageLock, onchange: async e => { await setSetting('stageLock', e.target.checked); V.stageUnlocked = false; if (e.target.checked) { import('./util.js').then(u => u.closeTopSheet()); setChrome(false); toast('Stage lock on — press and hold to unlock', 2500); } } }))),
    h('p', { class: 'small muted' }, 'Bluetooth page turners (AirTurn, PageFlip, Donner…) work out of the box in keyboard mode (arrow or page keys). Remap keys in Settings › Page Turning.'));
  draw();
  sheet('Display Options', body, { size: 'small' });
}

// ---------- Autoturn (metronome-driven) & auto-scroll ----------
function autoturnEditor() {
  const sc = V.score;
  sc.beatsPerPage = sc.beatsPerPage || {};
  const bpb = parseInt((sc.timeSig || '4/4').split('/')[0]) || 4;
  const rows = sc.pages.map((p, i) => {
    const inp = h('input', { type: 'number', value: sc.beatsPerPage[p.uid] || '', placeholder: 'beats', style: { width: '90px' } });
    const meas = h('input', { type: 'number', placeholder: 'bars', style: { width: '80px' }, oninput: () => { inp.value = (+meas.value || 0) * bpb; } });
    inp.addEventListener('input', () => { sc.beatsPerPage[p.uid] = +inp.value || 0; });
    return h('div', { class: 'row gap', style: { margin: '4px 0' } }, h('span', { style: { width: '70px' } }, 'Page ' + (i + 1)), meas, h('span', { class: 'muted small' }, '× ' + bpb + ' ='), inp);
  });
  const on = h('input', { type: 'checkbox', checked: !!sc.autoturn });
  const sh = sheet('Autoturn', h('div', { class: 'dlg' },
    h('p', { class: 'small muted' }, 'Enter how many beats (or bars) are on each page. While the metronome runs, pages turn by themselves. In fit-width mode the page also scrolls halfway through.'),
    h('label', { class: 'row gap' }, on, 'Autoturn enabled for this score'), h('div', {}, rows)),
    { right: btn('Save', async () => { sc.autoturn = on.checked; await saveScore(sc); sh.close(); }, { class: 'primary-text' }) });
}
window.addEventListener('fs:beat', e => {
  if (!V.open) return;
  const { beat, bpm } = e.detail || {};
  if (state.settings.visualMetronome !== false && e.detail.visual) {
    V.metroBorder.classList.add('on'); V.metroBorder.classList.toggle('accent', beat === 0);
    setTimeout(() => V.metroBorder.classList.remove('on'), Math.min(120, 30000 / (bpm || 60)));
  }
  const sc = V.score;
  if (!sc.autoturn) return;
  const need = sc.beatsPerPage?.[sc.pages[V.page]?.uid];
  if (!need) return;
  V.beatCount++;
  const sp = V.specs?.[0];
  if (sp && sp.tall && V.beatCount === Math.floor(need / 2)) { V.scrollY = sp.h - innerHeight; show(); }
  if (V.beatCount >= need) { V.beatCount = 0; next(); }
});
window.addEventListener('fs:metronome-stop', () => { V.beatCount = 0; });
window.addEventListener('fs:turn', e => { if (V.open) (e.detail > 0 ? next() : prev()); });

function startAutoscroll() {
  if (!state.settings.scrollMode) { setSetting('scrollMode', true).then(() => show()); }
  V.autoscroll = state.settings.autoscrollSpeed || 30; // px per second
  const ctl = h('div', { class: 'vbanner', style: { top: 'auto', bottom: 'calc(150px + var(--safe-b))' } }, icon('scroll', 16),
    h('input', { type: 'range', min: 5, max: 200, value: V.autoscroll, 'aria-label': 'Scroll speed', style: { width: '160px' }, oninput: e => { V.autoscroll = +e.target.value; setSetting('autoscrollSpeed', V.autoscroll); } }),
    btn('Pause', e => { V.asPaused = !V.asPaused; e.currentTarget.lastChild.textContent = V.asPaused ? 'Play' : 'Pause'; }, { class: 'sm' }),
    btn('Stop', () => stopAutoscroll(), { class: 'sm' }));
  ctl.id = 'as-ctl'; V.el.append(ctl);
  let last = performance.now(), acc = 0;
  const tick = t => {
    if (!V.autoscroll || !V.open) return;
    const dt = (t - last) / 1000; last = t;
    if (!V.asPaused && V.mode === 'scroll') { acc += V.autoscroll * dt; if (acc >= 1) { V.stage.scrollTop += Math.floor(acc); acc -= Math.floor(acc); } }
    V._asRaf = requestAnimationFrame(tick);
  };
  V._asRaf = requestAnimationFrame(tick);
}
function stopAutoscroll() { V.autoscroll = 0; cancelAnimationFrame(V._asRaf); $('#as-ctl')?.remove(); }

export function currentEntry() { return V.score?.pages?.[V.page]; }
export function refreshViewer() { if (V.open) { V.sizes.clear(); V.bottomBar._built = false; show(); updateChrome(); } }
