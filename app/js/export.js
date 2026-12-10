// Exporting & sharing: flattened PDFs (annotations, rearranged pages, crops), zips with folder
// structure, setlists (.4ss forScore-compatible, combined PDF, text, Standlight package), printing.
import { state, getFileBlob, getAnnotations, db } from './db.js';
import { ensurePages, cropFor, renderEntry, pageSize, drawTemplate } from './pdf.js';
import { drawItems } from './annotate-draw.js';
import { expandSetlist, scorePaths } from './model.js';
import { h, btn, sheet, toast, saveFile, download, cleanPath, joinPath, icon } from './util.js';
import { progressUI } from './importer.js';

const safe = s => (s || 'Untitled').replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 120);

// Build a PDF for a score (or bookmark range) honoring page order/rotation/crop, optionally flattening annotations.
export async function buildPdf(score, { annotations = true, start = 1, end = null, crop = true } = {}) {
  const { PDFDocument, degrees } = window.PDFLib;
  ensurePages(score);
  const srcBytes = await (await getFileBlob(score.fileId)).arrayBuffer();
  const src = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
  const out = await PDFDocument.create();
  out.setTitle(score.title); if (score.composers?.length) out.setAuthor(score.composers.join(', '));
  if (score.tags?.length || score.genres?.length) out.setKeywords([...(score.genres || []), ...(score.tags || [])]);
  out.setCreator('Standlight');
  const visible = new Set((score.layers || []).filter(l => l.visible !== false).map(l => l.id));
  const last = end || score.pages.length;
  for (let i = start - 1; i < last; i++) {
    const e = score.pages[i];
    const ann = annotations ? (await getAnnotations(score.id, e.uid)).items.filter(it => !it.l || visible.has(it.l) || !(score.layers || []).some(l => l.id === it.l)) : [];
    const c = crop ? cropFor(score, e) : { x: 0, y: 0, w: 1, h: 1 };
    const srcPage = e.src >= 0 && !e.blank ? src.getPage(Math.min(e.src, src.getPageCount() - 1)) : null;
    const totalRot = srcPage ? ((srcPage.getRotation().angle || 0) + (e.rot || 0)) % 360 : 0;
    if (srcPage && totalRot === 0) {
      const [p] = await out.copyPages(src, [Math.min(e.src, src.getPageCount() - 1)]);
      const cb = p.getCropBox();
      const cropped = c.x > 0.001 || c.y > 0.001 || c.w < 0.999 || c.h < 0.999;
      if (cropped) { const box = [cb.x + c.x * cb.width, cb.y + (1 - c.y - c.h) * cb.height, c.w * cb.width, c.h * cb.height]; p.setCropBox(...box); p.setMediaBox(...box); }
      out.addPage(p);
      if (ann.length) {
        const k = 2.5; // overlay resolution (px per pt)
        const cv = document.createElement('canvas'); cv.width = Math.round(cb.width * k); cv.height = Math.round(cb.height * k);
        drawItems(cv.getContext('2d'), ann, cv.width, cv.height, { x: 0, y: 0, w: 1, h: 1 });
        const png = await out.embedPng(await canvasBytes(cv, 'image/png'));
        p.drawImage(png, { x: cb.x, y: cb.y, width: cb.width, height: cb.height });
      }
    } else {
      // rotated or blank page: rasterize at ~200 dpi
      const sz = await pageSize(score, e);
      const scale = 200 / 72;
      const r = await renderEntry(score, e, scale, 1);
      const cv = document.createElement('canvas'); cv.width = r.width; cv.height = r.height;
      const ctx = cv.getContext('2d'); ctx.drawImage(r, 0, 0);
      if (ann.length) drawItems(ctx, ann, cv.width, cv.height, c);
      const jpg = await out.embedJpg(await canvasBytes(cv, 'image/jpeg', 0.9));
      const p = out.addPage([sz.w, sz.h]);
      p.drawImage(jpg, { x: 0, y: 0, width: sz.w, height: sz.h });
    }
  }
  return out.save();
}
async function canvasBytes(cv, type, q) { const b = await new Promise(r => cv.toBlob(r, type, q)); return new Uint8Array(await b.arrayBuffer()); }

export async function exportScoreSheet(s) {
  const ann = h('input', { type: 'checkbox', checked: true });
  const bms = [...state.bookmarks.values()].filter(b => b.scoreId === s.id);
  const sh = sheet('Share “' + s.title + '”', h('div', { class: 'dlg' },
    h('label', { class: 'row gap' }, ann, 'Include annotations (flattened)'),
    h('div', { class: 'group' },
      row('pages', 'PDF', 'Share or save to Files / iCloud / Drive / USB / AirDrop', async () => { sh.close(); await sharePdf(s, { annotations: ann.checked }); }),
      row('zip', 'Standlight Score Package', 'PDF + metadata + annotations + bookmarks + audio — lossless for other Standlight users', async () => { sh.close(); await sharePackage([s.id], safe(s.title)); }),
      row('export', 'Print', 'With your annotations', async () => { sh.close(); await printScore(s, ann.checked); }),
      ...bms.map(b => row('bookmark', 'Bookmark: ' + b.title, `pages ${b.start}–${b.end} as its own PDF`, async () => { sh.close(); const bytes = await buildPdf(s, { annotations: ann.checked, start: b.start, end: b.end }); await saveFile(new Blob([bytes], { type: 'application/pdf' }), safe(b.title) + '.pdf', b.title); })),
      row('pages', 'Original PDF', 'The untouched file you imported', async () => { sh.close(); const blob = await getFileBlob(s.fileId); await saveFile(blob, safe(s.title) + '.pdf', s.title); }))), { size: 'small' });
}
function row(ic, title, sub, fn) { return h('div', { class: 'gi click', onclick: fn }, icon(ic, 22), h('div', { class: 'grow' }, h('b', {}, title), h('div', { class: 'small muted' }, sub))); }

export async function sharePdf(s, opts) {
  toast('Preparing PDF…');
  const bytes = await buildPdf(s, opts);
  await saveFile(new Blob([bytes], { type: 'application/pdf' }), safe(s.title) + '.pdf', s.title);
}
export async function printScore(s, annotations = true) {
  const bytes = await buildPdf(s, { annotations });
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const w = window.open(url, '_blank');
  if (!w) download(new Blob([bytes], { type: 'application/pdf' }), safe(s.title) + '.pdf');
  else setTimeout(() => { try { w.print(); } catch { } }, 1200);
}

// Zip of PDFs preserving folder structure (great for USB sticks / sharing with non-Standlight users)
export async function exportScoresZip(ids, name = 'Standlight Export', basePath = '') {
  const ann = confirm('Flatten annotations into the PDFs?\n\nOK = include annotations (slower)\nCancel = original PDFs');
  const ui = progressUI('Exporting');
  const files = {};
  let i = 0;
  for (const id of ids) {
    const s = state.scores.get(id); i++;
    ui.set(i, ids.length, s.title);
    const rel = cleanPath(basePath) && cleanPath(s.path).startsWith(cleanPath(basePath)) ? cleanPath(s.path).slice(cleanPath(basePath).length) : s.path;
    let fname = joinPath(rel, safe(s.title) + '.pdf');
    while (files[fname]) fname = fname.replace(/\.pdf$/, ' (2).pdf');
    const bytes = ann ? await buildPdf(s, { annotations: true }) : new Uint8Array(await (await getFileBlob(s.fileId)).arrayBuffer());
    files[fname] = [bytes, { level: 0 }];
  }
  const zip = window.fflate.zipSync(files);
  ui.done('Done');
  await saveFile(new Blob([zip], { type: 'application/zip' }), safe(name) + '.zip', name);
}

// Lossless Standlight package (subset of a backup)
export async function sharePackage(ids, name) {
  const { buildBackupZip } = await import('./backup.js');
  const blob = await buildBackupZip({ scoreIds: ids, includeSettings: false, title: name });
  await saveFile(blob, safe(name) + '.standlight', name);
}

export function exportSetlistSheet(sl) {
  const entries = expandSetlist(sl);
  const sh = sheet('Share Setlist', h('div', { class: 'group' },
    row('zip', 'Standlight Setlist Package', 'Scores + annotations + order; opens in Standlight', async () => { sh.close(); const { buildBackupZip } = await import('./backup.js'); const blob = await buildBackupZip({ scoreIds: [...new Set(entries.filter(e => e.score).map(e => e.score.id))], setlistIds: [sl.id], includeSettings: false, title: sl.title }); await saveFile(blob, safe(sl.title) + '.freescore', sl.title); }),
    row('zap', 'forScore Setlist (.4ss)', 'Open XML format with embedded PDFs — forScore 14.3+ can import it', async () => { sh.close(); await export4ss(sl, entries); }),
    row('pages', 'One Combined PDF', 'Every piece in order with annotations — perfect for printing or a page-turner', async () => { sh.close(); await combinedPdf(sl, entries); }),
    row('zip', 'Zip of PDFs', 'Numbered in setlist order', async () => { sh.close(); await setlistZip(sl, entries); }),
    row('text', 'Text List', 'For emails, programs, rehearsal plans', async () => { sh.close(); const txt = sl.title + (sl.date ? ' — ' + sl.date : '') + '\n\n' + entries.map((e, i) => `${i + 1}. ${e.title}${e.score?.composers?.length ? ' — ' + e.score.composers.join(', ') : ''}${e.score?.duration ? ' (' + Math.round(e.score.duration / 60) + ' min)' : ''}`).join('\n'); if (navigator.share) navigator.share({ text: txt, title: sl.title }).catch(() => { }); else { await navigator.clipboard.writeText(txt); toast('Copied'); } })), { size: 'small' });
}
async function export4ss(sl, entries) {
  const esc = s => (s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const lines = [`<forScore kind="setlist" version="1.0" title="${esc(sl.title)}">`];
  for (const e of entries) {
    if (e.kind === 'placeholder') { lines.push(`  <placeholder title="${esc(e.title)}" />`); continue; }
    const fname = safe(e.score.title) + '.pdf';
    if (e.kind === 'bookmark') { lines.push(`  <bookmark title="${esc(e.bookmark.title)}" path="${esc(fname)}" />`); continue; }
    const bytes = await buildPdf(e.score, { annotations: true });
    let b64 = ''; const CH = 0x8000; for (let i = 0; i < bytes.length; i += CH) b64 += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    lines.push(`  <score title="${esc(e.score.title)}" path="${esc(fname)}" data="${btoa(b64)}" />`);
  }
  lines.push('</forScore>');
  await saveFile(new Blob([lines.join('\n')], { type: 'application/xml' }), safe(sl.title) + '.4ss', sl.title);
}
async function combinedPdf(sl, entries) {
  const { PDFDocument } = window.PDFLib;
  const ui = progressUI('Building PDF');
  const out = await PDFDocument.create(); out.setTitle(sl.title);
  let i = 0;
  for (const e of entries) {
    i++; ui.set(i, entries.length, e.title);
    if (!e.score) continue;
    const bytes = await buildPdf(e.score, { annotations: true, start: e.bookmark?.start || 1, end: e.bookmark?.end || null });
    const doc = await PDFDocument.load(bytes);
    (await out.copyPages(doc, doc.getPageIndices())).forEach(p => out.addPage(p));
  }
  ui.done();
  await saveFile(new Blob([await out.save()], { type: 'application/pdf' }), safe(sl.title) + '.pdf', sl.title);
}
async function setlistZip(sl, entries) {
  const files = {}; let i = 0;
  for (const e of entries) {
    i++; if (!e.score) continue;
    const bytes = await buildPdf(e.score, { annotations: true, start: e.bookmark?.start || 1, end: e.bookmark?.end || null });
    files[`${String(i).padStart(2, '0')} ${safe(e.title)}.pdf`] = [bytes, { level: 0 }];
  }
  await saveFile(new Blob([window.fflate.zipSync(files)], { type: 'application/zip' }), safe(sl.title) + '.zip', sl.title);
}
