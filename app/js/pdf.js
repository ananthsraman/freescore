// PDF loading + rendering (PDF.js), with document and render caches.
import * as pdfjsLib from '../vendor/pdf.min.mjs';
import { getFileBlob, uid } from './db.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.mjs', import.meta.url).href;
export { pdfjsLib };

const docCache = new Map(); // fileId -> Promise<PDFDocumentProxy>
const DOC_MAX = 6;

export async function loadDoc(fileId) {
  if (docCache.has(fileId)) {
    const p = docCache.get(fileId); docCache.delete(fileId); docCache.set(fileId, p); return p;
  }
  const p = (async () => {
    const blob = await getFileBlob(fileId);
    if (!blob) throw new Error('File missing from storage');
    const data = new Uint8Array(await blob.arrayBuffer());
    return pdfjsLib.getDocument({ data, isEvalSupported: false, disableFontFace: false, useSystemFonts: true }).promise;
  })();
  docCache.set(fileId, p);
  p.catch(() => docCache.delete(fileId));
  while (docCache.size > DOC_MAX) {
    const [k, old] = docCache.entries().next().value;
    docCache.delete(k); old.then(d => d.destroy()).catch(() => { });
  }
  return p;
}
export function forgetDoc(fileId) {
  const p = docCache.get(fileId);
  if (p) { docCache.delete(fileId); p.then(d => d.destroy()).catch(() => { }); }
  for (const k of renderCache.keys()) if (k.startsWith(fileId + ':')) renderCache.delete(k);
}

export async function loadDocFromData(data) {
  return pdfjsLib.getDocument({ data, isEvalSupported: false }).promise;
}

// Default page map for a fresh score
export function defaultPages(n) {
  return Array.from({ length: n }, (_, i) => ({ uid: 'p' + i, src: i, rot: 0 }));
}
export function ensurePages(score) {
  if (!score.pages || !score.pages.length) score.pages = defaultPages(score.pageCount || 1);
  return score.pages;
}
export function newPageUid() { return uid('pg'); }

// Crop rect for a page entry (normalized to rotated page)
export function cropFor(score, entry) {
  const c = score.crop && score.crop[entry.uid];
  if (c) return c;
  const m = score.margin || 0;
  return { x: m, y: m, w: 1 - 2 * m, h: 1 - 2 * m };
}

const BLANK_W = 612, BLANK_H = 792;

// Returns {w,h} in PDF points of the visible (cropped+rotated) page
export async function pageSize(score, entry) {
  const c = cropFor(score, entry);
  if (entry.blank || entry.src < 0) return { w: BLANK_W * c.w, h: BLANK_H * c.h };
  const doc = await loadDoc(score.fileId);
  const page = await doc.getPage(Math.min(entry.src + 1, doc.numPages));
  const vp = page.getViewport({ scale: 1, rotation: (page.rotate + (entry.rot || 0)) % 360 });
  return { w: vp.width * c.w, h: vp.height * c.h };
}

const renderCache = new Map();
const RENDER_MAX = 16;
function cacheGet(k) { const v = renderCache.get(k); if (v) { renderCache.delete(k); renderCache.set(k, v); } return v; }
function cachePut(k, v) { renderCache.set(k, v); while (renderCache.size > RENDER_MAX) renderCache.delete(renderCache.keys().next().value); }
export function clearRenderCache() { renderCache.clear(); }

// Render a page entry so the visible area is `scale` CSS px per PDF point.
// Returns a canvas (device pixels) with dataset.cssW/cssH.
export async function renderEntry(score, entry, scale, dpr = Math.min(window.devicePixelRatio || 1, 3)) {
  const c = cropFor(score, entry);
  const key = `${score.fileId}:${entry.src}:${entry.rot || 0}:${entry.blank || ''}:${c.x.toFixed(4)},${c.y.toFixed(4)},${c.w.toFixed(4)},${c.h.toFixed(4)}:${scale.toFixed(3)}:${dpr}`;
  const hit = cacheGet(key);
  if (hit) return hit;
  const p = (async () => {
    if (entry.blank || entry.src < 0) return renderBlank(entry.blank || 'blank', c, scale, dpr);
    const doc = await loadDoc(score.fileId);
    const page = await doc.getPage(Math.min(entry.src + 1, doc.numPages));
    const rotation = (page.rotate + (entry.rot || 0)) % 360;
    const vp = page.getViewport({ scale: scale * dpr, rotation });
    const canvas = document.createElement('canvas');
    // cap canvas size for iPad memory limits (~16.7M px)
    let w = Math.round(vp.width * c.w), hh = Math.round(vp.height * c.h);
    const maxPx = 14e6;
    let k = 1;
    if (w * hh > maxPx) k = Math.sqrt(maxPx / (w * hh));
    const vp2 = k === 1 ? vp : page.getViewport({ scale: scale * dpr * k, rotation });
    canvas.width = Math.max(1, Math.round(vp2.width * c.w));
    canvas.height = Math.max(1, Math.round(vp2.height * c.h));
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({
      canvasContext: ctx, viewport: vp2,
      transform: [1, 0, 0, 1, -c.x * vp2.width, -c.y * vp2.height],
      annotationMode: pdfjsLib.AnnotationMode ? pdfjsLib.AnnotationMode.ENABLE : 1,
    }).promise;
    canvas.dataset.cssW = (vp.width * c.w) / dpr;
    canvas.dataset.cssH = (vp.height * c.h) / dpr;
    return canvas;
  })();
  cachePut(key, p);
  p.catch(() => renderCache.delete(key));
  return p;
}

export function renderBlank(kind, c, scale, dpr) {
  const W = BLANK_W * scale, H = BLANK_H * scale;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * c.w * dpr); canvas.height = Math.round(H * c.h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.translate(-c.x * W, -c.y * H);
  drawTemplate(ctx, kind, W, H);
  canvas.dataset.cssW = W * c.w; canvas.dataset.cssH = H * c.h;
  return canvas;
}

// Manuscript templates: blank, staff (12 staves), grand (piano), tab (guitar), lined, grid
export function drawTemplate(ctx, kind, W, H) {
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#222'; ctx.lineWidth = Math.max(0.6, W / 900);
  const mx = W * 0.07, top = H * 0.07, bottom = H * 0.95;
  const staff = (y, lines = 5, gap = H * 0.0105) => {
    for (let i = 0; i < lines; i++) { ctx.beginPath(); ctx.moveTo(mx, y + i * gap); ctx.lineTo(W - mx, y + i * gap); ctx.stroke(); }
    return gap * (lines - 1);
  };
  if (kind === 'staff') {
    const n = 12, step = (bottom - top) / n;
    for (let i = 0; i < n; i++) staff(top + i * step);
  } else if (kind === 'grand') {
    const n = 6, step = (bottom - top) / n;
    for (let i = 0; i < n; i++) {
      const y = top + i * step; const h1 = staff(y); staff(y + h1 + step * 0.22);
      ctx.beginPath(); ctx.moveTo(mx, y); ctx.lineTo(mx, y + h1 * 2 + step * 0.22); ctx.stroke();
    }
  } else if (kind === 'tab') {
    const n = 8, step = (bottom - top) / n;
    for (let i = 0; i < n; i++) staff(top + i * step, 6, H * 0.011);
  } else if (kind === 'lined') {
    for (let y = top; y < bottom; y += H * 0.03) { ctx.beginPath(); ctx.moveTo(mx, y); ctx.lineTo(W - mx, y); ctx.globalAlpha = 0.35; ctx.stroke(); ctx.globalAlpha = 1; }
  } else if (kind === 'grid') {
    ctx.globalAlpha = 0.2;
    for (let x = mx; x <= W - mx; x += W * 0.04) { ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke(); }
    for (let y = top; y <= bottom; y += W * 0.04) { ctx.beginPath(); ctx.moveTo(mx, y); ctx.lineTo(W - mx, y); ctx.stroke(); }
    ctx.globalAlpha = 1;
  }
}

// Thumbnail as JPEG data URL (small, stored on the score)
// Small pictures of a page. A page rasterized straight to thumbnail size draws every staff line at least one
// pixel wide, so a dense page turns into solid black bars. Render well above the target size, then shrink
// smoothly in halves so the lines average out to gray, as they look on paper.
export const THUMB_V = 2; // bump to rebuild stored library thumbnails (see upgradeThumbs)
export function downscale(src, width) {
  let c = src;
  while (c.width / 2 >= width) { const n = document.createElement('canvas'); n.width = Math.round(c.width / 2); n.height = Math.round(c.height / 2); const x = n.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, n.width, n.height); c = n; }
  const out = document.createElement('canvas'); out.width = Math.round(width); out.height = Math.max(1, Math.round(c.height * width / c.width));
  const x = out.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, out.width, out.height); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, out.width, out.height);
  return out;
}
export async function renderSmall(score, entry, width, min = 900) {
  const sz = await pageSize(score, entry);
  const big = await renderEntry(score, entry, Math.max(width * 4, min) / sz.w, 1); // at least ~900 px wide: lines stay thinner than a pixel after shrinking
  return downscale(big, width);
}
// Library card thumbnail: 360 px covers a ~180 pt card on a Retina iPad.
export async function makeThumb(score, entry, width = 360) {
  try {
    const t = await renderSmall(score, entry, width);
    if (score) score.thumbV = THUMB_V;
    return t.toDataURL('image/jpeg', 0.8);
  } catch (e) { console.warn('thumb failed', e); return ''; }
}
// Rebuild thumbnails made by an older version, quietly and one at a time, after the app has settled.
export async function upgradeThumbs(state, saveScore) {
  for (const s of [...state.scores.values()]) {
    if (s.deletedAt || !s.pages?.length || s.thumbV === THUMB_V) continue;
    const t = await makeThumb(s, s.pages[0]); if (t) { s.thumb = t; await saveScore(s); }
    await new Promise(r => setTimeout(r, 150));
  }
}

// Info dictionary + some text for search
export async function inspectPdf(doc) {
  const out = { pageCount: doc.numPages, title: '', author: '', subject: '', keywords: '', text: '', outline: [] };
  try {
    const md = await doc.getMetadata();
    const info = md.info || {};
    out.title = (info.Title || '').trim();
    out.author = (info.Author || '').trim();
    out.subject = (info.Subject || '').trim();
    out.keywords = (info.Keywords || '').trim();
  } catch { }
  try {
    const parts = [];
    for (let i = 1; i <= Math.min(doc.numPages, 3); i++) {
      const p = await doc.getPage(i);
      const tc = await p.getTextContent();
      parts.push(tc.items.map(it => it.str).join(' '));
    }
    out.text = parts.join(' ').replace(/\s+/g, ' ').slice(0, 3000);
  } catch { }
  try {
    const ol = await doc.getOutline();
    if (ol && ol.length) {
      for (const item of ol.slice(0, 200)) {
        let pageIndex = null;
        try {
          let dest = item.dest;
          if (typeof dest === 'string') dest = await doc.getDestination(dest);
          if (dest && dest[0]) pageIndex = await doc.getPageIndex(dest[0]);
        } catch { }
        if (pageIndex != null) out.outline.push({ title: item.title, page: pageIndex });
      }
    }
  } catch { }
  return out;
}

// Auto-detect whitespace margins on a rendered page → crop rect
export async function detectCrop(score, entry) {
  const sz = await pageSize(score, { ...entry });
  const raw = { ...score, crop: {}, margin: 0 };
  const canvas = await renderEntry(raw, entry, 300 / sz.w, 1);
  const ctx = canvas.getContext('2d');
  const { width: W, height: H } = canvas;
  const d = ctx.getImageData(0, 0, W, H).data;
  const dark = (x, y) => { const i = (y * W + x) * 4; return (d[i] + d[i + 1] + d[i + 2]) / 3 < 200; };
  const rowInk = y => { let n = 0; for (let x = 0; x < W; x++) if (dark(x, y)) n++; return n; };
  const colInk = x => { let n = 0; for (let y = 0; y < H; y++) if (dark(x, y)) n++; return n; };
  const thr = 2;
  let t = 0; while (t < H - 1 && rowInk(t) <= thr) t++;
  let b = H - 1; while (b > t && rowInk(b) <= thr) b--;
  let l = 0; while (l < W - 1 && colInk(l) <= thr) l++;
  let r = W - 1; while (r > l && colInk(r) <= thr) r--;
  const pad = 0.015;
  const x = Math.max(0, l / W - pad), y = Math.max(0, t / H - pad);
  const x2 = Math.min(1, r / W + pad), y2 = Math.min(1, b / H + pad);
  if (x2 - x < 0.2 || y2 - y < 0.2) return null;
  return { x, y, w: x2 - x, h: y2 - y };
}
