// Page management: rearrange/rotate/duplicate/delete/insert (non-destructive), crop & margins
// (manual + automatic whitespace detection), merge, split/extract, scan, manuscript templates.
import { state, saveScore, newScore, putFile, getFileBlob, db, uid } from './db.js';
import { ensurePages, renderEntry, pageSize, detectCrop, newPageUid, cropFor, forgetDoc, clearRenderCache } from './pdf.js';
import { h, icon, btn, sheet, toast, promptDlg, confirmDlg, menu, $, $$, clamp, pickFiles, cleanPath } from './util.js';
import { addPdf, imagesToPdf, imageToJpeg, progressUI } from './importer.js';

const TEMPLATES = [['blank', 'Blank'], ['staff', 'Staff paper (12 staves)'], ['grand', 'Piano grand staff'], ['tab', 'Guitar tab'], ['lined', 'Lined'], ['grid', 'Grid']];

export function pageManager(score, onDone) {
  ensurePages(score);
  let pages = score.pages.map(p => ({ ...p }));
  const sel = new Set();
  const grid = h('div', { class: 'pm-grid' });
  const bar = h('div', { class: 'row gap wrap', style: { marginBottom: '12px' } });
  const draw = () => {
    grid.replaceChildren(...pages.map((p, i) => {
      const cv = h('canvas');
      const el = h('div', { class: 'pm-page' + (sel.has(i) ? ' sel' : '') }, cv, h('div', { class: 'n' }, String(i + 1) + (p.blank ? ' · ' + p.blank : '') + (p.rot ? ` · ${p.rot}°` : '')));
      el.addEventListener('click', () => { sel.has(i) ? sel.delete(i) : sel.add(i); draw(); });
      pageSize(score, p).then(sz => renderEntry({ ...score, crop: {} , margin: 0 }, p, 130 / sz.w, 2)).then(r => { cv.width = r.width; cv.height = r.height; cv.getContext('2d').drawImage(r, 0, 0); }).catch(() => { });
      return el;
    }));
    const n = sel.size, idx = [...sel].sort((a, b) => a - b);
    bar.replaceChildren(
      h('span', { class: 'small muted' }, n ? `${n} selected` : 'Tap pages to select'),
      btn('Rotate ⟲', () => { idx.forEach(i => pages[i].rot = ((pages[i].rot || 0) + 270) % 360); draw(); }, { class: 'sm', disabled: !n }),
      btn('Rotate ⟳', () => { idx.forEach(i => pages[i].rot = ((pages[i].rot || 0) + 90) % 360); draw(); }, { class: 'sm', disabled: !n }),
      btn('◀ Move', () => { if (idx[0] === 0) return; for (const i of idx) { [pages[i - 1], pages[i]] = [pages[i], pages[i - 1]]; } const ns = idx.map(i => i - 1); sel.clear(); ns.forEach(i => sel.add(i)); draw(); }, { class: 'sm', disabled: !n }),
      btn('Move ▶', () => { if (idx[idx.length - 1] === pages.length - 1) return; for (const i of [...idx].reverse()) { [pages[i + 1], pages[i]] = [pages[i], pages[i + 1]]; } const ns = idx.map(i => i + 1); sel.clear(); ns.forEach(i => sel.add(i)); draw(); }, { class: 'sm', disabled: !n }),
      btn('Move to…', async () => { const v = await promptDlg('Move selected pages to position', { placeholder: `1–${pages.length}` }); const pos = clamp((+v || 1) - 1, 0, pages.length); const moving = idx.map(i => pages[i]); pages = pages.filter((_, i) => !sel.has(i)); pages.splice(Math.min(pos, pages.length), 0, ...moving); sel.clear(); draw(); }, { class: 'sm', disabled: !n }),
      btn('Duplicate', () => { const ins = idx.map(i => ({ ...pages[i], uid: newPageUid(), dupOf: pages[i].uid })); pages.splice(idx[idx.length - 1] + 1, 0, ...ins); sel.clear(); draw(); }, { class: 'sm', disabled: !n }),
      btn('Delete', () => { if (n >= pages.length) return toast('A score needs at least one page'); pages = pages.filter((_, i) => !sel.has(i)); sel.clear(); draw(); }, { class: 'sm danger', disabled: !n }),
      btn('Insert Blank', e => menu(e.currentTarget, TEMPLATES.map(([k, l]) => ({ label: l, fn: () => { const at = n ? idx[idx.length - 1] + 1 : pages.length; pages.splice(at, 0, { uid: newPageUid(), src: -1, rot: 0, blank: k }); draw(); } }))), { class: 'sm', icon: 'plus' }),
      btn('Add PDF / Images', () => appendFile(), { class: 'sm', icon: 'import' }),
      btn('Extract to New Score', () => extract(), { class: 'sm', disabled: !n }),
      btn('Reverse', () => { pages.reverse(); draw(); }, { class: 'sm' }),
      btn('Reset Order', () => { pages = Array.from({ length: score.pageCount }, (_, i) => ({ uid: 'p' + i, src: i, rot: 0 })); sel.clear(); draw(); }, { class: 'sm' }));
  };
  async function appendFile() {
    const files = await pickFiles({ accept: 'application/pdf,.pdf,image/*', multiple: true });
    if (!files.length) return;
    const { PDFDocument } = window.PDFLib;
    const base = await PDFDocument.load(await (await getFileBlob(score.fileId)).arrayBuffer(), { ignoreEncryption: true });
    const before = base.getPageCount();
    const imgs = files.filter(f => !/pdf$/i.test(f.type) && !/\.pdf$/i.test(f.name));
    for (const f of files.filter(f => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name))) {
      const d = await PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: true });
      (await base.copyPages(d, d.getPageIndices())).forEach(p => base.addPage(p));
    }
    if (imgs.length) { const d = await PDFDocument.load(await imagesToPdf(imgs)); (await base.copyPages(d, d.getPageIndices())).forEach(p => base.addPage(p)); }
    const bytes = await base.save();
    const newId = await putFile(new Blob([bytes], { type: 'application/pdf' }), score.filename || score.title + '.pdf');
    const oldId = score.fileId;
    score.fileId = newId; forgetDoc(oldId);
    const after = base.getPageCount();
    for (let i = before; i < after; i++) pages.push({ uid: newPageUid(), src: i, rot: 0 });
    score.pageCount = after;
    if (![...state.scores.values()].some(o => o.fileId === oldId && o.id !== score.id)) db.del('files', oldId);
    await saveScore(score);
    draw(); toast(`Added ${after - before} pages`);
  }
  async function extract() {
    const title = await promptDlg('New score title', { value: score.title + ' (excerpt)' });
    if (!title) return;
    const chosen = [...sel].sort((a, b) => a - b).map(i => pages[i]);
    const { buildPdf } = await import('./export.js');
    const tmp = { ...score, pages: chosen };
    const bytes = await buildPdf(tmp, { annotations: true });
    const r = await addPdf(bytes, { name: title + '.pdf', path: score.path, meta: { title, composers: [...score.composers], genres: [...score.genres], tags: [...score.tags] } });
    toast('Created “' + r.score.title + '”');
  }
  draw();
  const sh = sheet('Pages — ' + score.title, h('div', {}, bar, grid, h('p', { class: 'small muted' }, 'Changes are non-destructive: the original PDF is never modified, and annotations follow their pages. Duplicated pages copy their annotations.')), {
    size: 'large',
    left: btn('Cancel', () => sh.close(), { class: 'ghost' }),
    right: btn('Save', async () => {
      // copy annotations for duplicated pages
      for (const p of pages) if (p.dupOf) { const a = await db.get('annotations', `${score.id}:${p.dupOf}`); if (a) await db.put('annotations', { ...structuredClone(a), key: `${score.id}:${p.uid}`, uid: p.uid }); delete p.dupOf; }
      score.pages = pages; score.thumb = await (await import('./pdf.js')).makeThumb(score, pages[0]);
      await saveScore(score); clearRenderCache(); sh.close(); onDone && onDone();
    }, { class: 'primary-text' }),
  });
}

// ---------- Crop ----------
export function cropEditor(score, pageIdx, onDone) {
  ensurePages(score);
  let i = pageIdx;
  const crops = structuredClone(score.crop || {});
  let margin = score.margin || 0;
  const stage = h('div', { class: 'crop-stage' });
  const cv = h('canvas');
  const box = h('div', { class: 'crop-box' });
  stage.append(cv, box);
  const info = h('span', { class: 'small muted grow' });
  const marginIn = h('input', { type: 'range', min: 0, max: 0.2, step: 0.005, value: margin, oninput: e => { margin = +e.target.value; place(); } });
  let rect = null;
  const cur = () => crops[score.pages[i].uid] || { x: margin, y: margin, w: 1 - 2 * margin, h: 1 - 2 * margin };
  const load = async () => {
    const e = score.pages[i];
    const raw = { ...score, crop: {}, margin: 0 };
    const sz = await pageSize(raw, e);
    const maxW = Math.min(innerWidth - 80, 760), maxH = innerHeight - 280;
    const s = Math.min(maxW / sz.w, maxH / sz.h);
    stage.style.width = sz.w * s + 'px'; stage.style.height = sz.h * s + 'px';
    const r = await renderEntry(raw, e, s);
    cv.width = r.width; cv.height = r.height; cv.getContext('2d').drawImage(r, 0, 0);
    rect = { ...cur() };
    info.textContent = `Page ${i + 1} of ${score.pages.length}` + (crops[e.uid] ? ' · custom crop' : ' · using margin');
    place();
  };
  const place = () => {
    if (!crops[score.pages[i].uid]) rect = { x: margin, y: margin, w: 1 - 2 * margin, h: 1 - 2 * margin };
    Object.assign(box.style, { left: rect.x * 100 + '%', top: rect.y * 100 + '%', width: rect.w * 100 + '%', height: rect.h * 100 + '%' });
    box.replaceChildren(...[[0, 0], [1, 0], [0, 1], [1, 1]].map(([hx, hy]) => {
      const hd = h('div', { class: 'hd', style: { left: `calc(${hx * 100}% - 13px)`, top: `calc(${hy * 100}% - 13px)` } });
      hd.addEventListener('pointerdown', ev => {
        ev.stopPropagation(); hd.setPointerCapture(ev.pointerId);
        const r0 = stage.getBoundingClientRect();
        const mv = e2 => {
          const x = clamp((e2.clientX - r0.left) / r0.width, 0, 1), y = clamp((e2.clientY - r0.top) / r0.height, 0, 1);
          let { x: x1, y: y1 } = rect, x2 = rect.x + rect.w, y2 = rect.y + rect.h;
          if (hx === 0) x1 = Math.min(x, x2 - 0.1); else x2 = Math.max(x, x1 + 0.1);
          if (hy === 0) y1 = Math.min(y, y2 - 0.1); else y2 = Math.max(y, y1 + 0.1);
          rect = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }; crops[score.pages[i].uid] = rect; place();
        };
        const upf = () => { hd.removeEventListener('pointermove', mv); hd.removeEventListener('pointerup', upf); };
        hd.addEventListener('pointermove', mv); hd.addEventListener('pointerup', upf);
      });
      return hd;
    }));
  };
  // drag whole box
  box.addEventListener('pointerdown', ev => {
    if (ev.target !== box) return; box.setPointerCapture(ev.pointerId);
    const r0 = stage.getBoundingClientRect(); const sx = ev.clientX, sy = ev.clientY, start = { ...rect };
    const mv = e2 => { rect = { ...start, x: clamp(start.x + (e2.clientX - sx) / r0.width, 0, 1 - start.w), y: clamp(start.y + (e2.clientY - sy) / r0.height, 0, 1 - start.h) }; crops[score.pages[i].uid] = rect; place(); };
    const upf = () => { box.removeEventListener('pointermove', mv); box.removeEventListener('pointerup', upf); };
    box.addEventListener('pointermove', mv); box.addEventListener('pointerup', upf);
  });
  const sh = sheet('Crop & Margins', h('div', { class: 'col gap' },
    h('div', { class: 'row gap wrap' },
      btn('◀', () => { if (i > 0) { i--; load(); } }, { class: 'sm' }), btn('▶', () => { if (i < score.pages.length - 1) { i++; load(); } }, { class: 'sm' }), info,
      btn('Auto (this page)', async () => { const c = await detectCrop(score, score.pages[i]); if (c) { crops[score.pages[i].uid] = c; rect = c; place(); } else toast('Could not detect margins'); }, { class: 'sm', icon: 'zap' }),
      btn('Auto-crop ALL pages', async () => { const ui = progressUI('Detecting margins'); for (let k = 0; k < score.pages.length; k++) { ui.set(k + 1, score.pages.length); const c = await detectCrop(score, score.pages[k]); if (c) crops[score.pages[k].uid] = c; } ui.done(); load(); }, { class: 'sm' }),
      btn('Apply to all pages', () => { for (const p of score.pages) crops[p.uid] = { ...rect }; toast('Applied to all pages'); }, { class: 'sm' }),
      btn('Reset page', () => { delete crops[score.pages[i].uid]; load(); }, { class: 'sm' }),
      btn('Reset all', () => { for (const k of Object.keys(crops)) delete crops[k]; margin = 0; marginIn.value = 0; load(); }, { class: 'sm' })),
    h('label', { class: 'field' }, 'Uniform margin trim for pages without a custom crop', marginIn),
    stage), {
    size: 'large',
    left: btn('Cancel', () => sh.close(), { class: 'ghost' }),
    right: btn('Save', async () => { score.crop = crops; score.margin = margin; score.thumb = await (await import('./pdf.js')).makeThumb(score, score.pages[0]); await saveScore(score); clearRenderCache(); sh.close(); onDone && onDone(); }, { class: 'primary-text' }),
  });
  load();
}

// ---------- Merge ----------
export async function mergeScores(ids) {
  const scores = ids.map(id => state.scores.get(id));
  const title = await promptDlg(`Merge ${ids.length} scores into one`, { value: scores[0].title + ' (merged)' });
  if (!title) return;
  const { PDFDocument } = window.PDFLib;
  const { buildPdf } = await import('./export.js');
  const ui = progressUI('Merging');
  const out = await PDFDocument.create();
  let k = 0;
  for (const s of scores) {
    k++; ui.set(k, scores.length, s.title);
    const d = await PDFDocument.load(await buildPdf(s, { annotations: false }));
    (await out.copyPages(d, d.getPageIndices())).forEach(p => out.addPage(p));
  }
  const r = await addPdf(await out.save(), { name: title + '.pdf', path: scores[0].path, meta: { title, composers: [...new Set(scores.flatMap(s => s.composers))] } });
  ui.done('Merged');
  toast('Created ' + r.score.title + ' — originals kept');
}

// ---------- Scan ----------
export async function scanFlow(dest = '') {
  const shots = [];
  const enhance = h('input', { type: 'checkbox', checked: true });
  const grid = h('div', { class: 'pm-grid' });
  const draw = () => grid.replaceChildren(...shots.map((f, i) => {
    const img = h('img', { src: URL.createObjectURL(f), style: { width: '100%', height: '100%', objectFit: 'contain' } });
    return h('div', { class: 'pm-page' }, img, h('div', { class: 'n' }, String(i + 1)),
      h('button', { class: 'btn sm', style: { position: 'absolute', top: '4px', right: '4px' }, onclick: () => { shots.splice(i, 1); draw(); } }, '✕'));
  }));
  const add = async (capture) => { const f = await pickFiles({ accept: 'image/*', multiple: !capture, capture: capture ? 'environment' : null }); shots.push(...f); draw(); };
  const sh = sheet('Scan Pages', h('div', { class: 'col gap' },
    h('div', { class: 'row gap wrap' }, btn('Take Photo', () => add(true), { icon: 'camera', class: 'primary' }), btn('From Photos', () => add(false), { icon: 'import' }),
      h('label', { class: 'row gap small' }, enhance, 'Clean up (whiten paper, darken ink)')),
    grid, h('p', { class: 'small muted' }, 'Shoot each page straight on in good light. Pages become one PDF in the order shown. Use Crop afterwards to trim edges.')), {
    size: 'large',
    right: btn('Create PDF', async () => {
      if (!shots.length) return toast('Add at least one page');
      const title = await promptDlg('Title', { value: 'Scan ' + new Date().toLocaleDateString() });
      if (!title) return;
      const bytes = await imagesToPdf(shots, { enhance: enhance.checked });
      const r = await addPdf(bytes, { name: title + '.pdf', path: dest, meta: { title } });
      sh.close(); toast('Scanned ' + shots.length + ' pages');
      import('./viewer.js').then(v => v.openScore(r.score.id));
    }, { class: 'primary-text' }),
  });
}

// ---------- Templates (vector manuscript paper) ----------
export async function templateFlow(dest = '') {
  let kind = 'staff';
  const n = h('input', { type: 'number', value: 4, min: 1, max: 100 });
  const t = h('input', { type: 'text', value: 'Manuscript' });
  const sh = sheet('New Blank Score', h('div', { class: 'dlg' },
    h('label', { class: 'field' }, 'Title', t),
    h('div', { class: 'chips' }, TEMPLATES.map(([k, l]) => h('button', { class: 'chip' + (k === kind ? ' on' : ''), onclick: e => { kind = k; $$('.chip', sh.body).forEach(c => c.classList.remove('on')); e.target.classList.add('on'); } }, l))),
    h('label', { class: 'field' }, 'Pages', n),
    btn('Create', async () => {
      const bytes = await templatePdf(kind, clamp(+n.value || 1, 1, 100));
      const r = await addPdf(bytes, { name: (t.value || 'Manuscript') + '.pdf', path: dest, meta: { title: t.value || 'Manuscript', tags: ['manuscript'] }, dedupe: false });
      sh.close(); import('./viewer.js').then(v => v.openScore(r.score.id));
    }, { class: 'primary' })), { size: 'small' });
}
export async function templatePdf(kind, count) {
  const { PDFDocument, rgb } = window.PDFLib;
  const doc = await PDFDocument.create();
  const W = 612, H = 792, mx = W * 0.07, top = H * 0.07, bottom = H * 0.95;
  for (let p = 0; p < count; p++) {
    const page = doc.addPage([W, H]);
    const line = (x1, y1, x2, y2, o = 1) => page.drawLine({ start: { x: x1, y: H - y1 }, end: { x: x2, y: H - y2 }, thickness: 0.6, color: rgb(0.13, 0.13, 0.13), opacity: o });
    const staff = (y, lines = 5, gap = H * 0.0105) => { for (let i = 0; i < lines; i++) line(mx, y + i * gap, W - mx, y + i * gap); return gap * (lines - 1); };
    if (kind === 'staff') { const s = (bottom - top) / 12; for (let i = 0; i < 12; i++) staff(top + i * s); }
    else if (kind === 'grand') { const s = (bottom - top) / 6; for (let i = 0; i < 6; i++) { const y = top + i * s; const hh = staff(y); staff(y + hh + s * 0.22); line(mx, y, mx, y + hh * 2 + s * 0.22); } }
    else if (kind === 'tab') { const s = (bottom - top) / 8; for (let i = 0; i < 8; i++) staff(top + i * s, 6, H * 0.011); }
    else if (kind === 'lined') { for (let y = top; y < bottom; y += H * 0.03) line(mx, y, W - mx, y, 0.35); }
    else if (kind === 'grid') { for (let x = mx; x <= W - mx; x += W * 0.04) line(x, top, x, bottom, 0.2); for (let y = top; y <= bottom; y += W * 0.04) line(mx, y, W - mx, y, 0.2); }
  }
  return doc.save();
}
