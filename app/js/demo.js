// Generates a small original demo library (engraved with pdf-lib vector drawing) so a new user
// can try every feature immediately: folders, bookmarks, setlist, links, tempo, key.
import { state, uid, saveBookmark, saveSetlist, saveScore } from './db.js';
import { toast } from './util.js';

// Tiny engraver: draws staves, clefs, noteheads with stems, barlines and a title.
export async function engrave({ title, composer, subtitle, pages, seed = 1, key = 0, tempoText = '' }) {
  const { PDFDocument, rgb, StandardFonts } = window.PDFLib;
  const doc = await PDFDocument.create();
  doc.setTitle(title); doc.setAuthor(composer); doc.setKeywords(['freeScore demo']);
  const serif = await doc.embedFont(StandardFonts.TimesRoman);
  const serifB = await doc.embedFont(StandardFonts.TimesRomanBold);
  const serifI = await doc.embedFont(StandardFonts.TimesRomanItalic);
  const W = 612, H = 792, mx = 54, ink = rgb(0.08, 0.08, 0.08);
  let r = seed; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  const gap = 7; // staff line spacing
  for (let p = 0; p < pages.length; p++) {
    const page = doc.addPage([W, H]);
    const L = (x1, y1, x2, y2, t = 0.7) => page.drawLine({ start: { x: x1, y: H - y1 }, end: { x: x2, y: H - y2 }, thickness: t, color: ink });
    let y = 60;
    if (p === 0) {
      const tw = serifB.widthOfTextAtSize(title, 24);
      page.drawText(title, { x: (W - tw) / 2, y: H - 70, size: 24, font: serifB, color: ink });
      if (subtitle) { const sw = serifI.widthOfTextAtSize(subtitle, 13); page.drawText(subtitle, { x: (W - sw) / 2, y: H - 92, size: 13, font: serifI, color: ink }); }
      const cw = serif.widthOfTextAtSize(composer, 12);
      page.drawText(composer, { x: W - mx - cw, y: H - 118, size: 12, font: serif, color: ink });
      if (tempoText) page.drawText(tempoText, { x: mx, y: H - 132, size: 11, font: serifB, color: ink });
      y = 150;
    }
    const section = pages[p];
    if (section.heading) { page.drawText(section.heading, { x: mx, y: H - y, size: 14, font: serifB, color: ink }); y += 22; }
    const systems = section.systems || 9;
    for (let s = 0; s < systems && y < H - 70; s++) {
      const top = y;
      for (let i = 0; i < 5; i++) L(mx, top + i * gap, W - mx, top + i * gap, 0.6);
      L(mx, top, mx, top + 4 * gap, 1); L(W - mx, top, W - mx, top + 4 * gap, s === systems - 1 && p === pages.length - 1 ? 3 : 1);
      // clef glyph substitute: stylised G-clef curve
      page.drawSvgPath('M 8 30 C 0 20 4 6 12 4 C 18 2 18 12 10 18 C 2 24 4 34 12 34 C 20 34 20 22 12 22 L 10 -6 C 9 -12 15 -12 15 -6', { x: mx + 4, y: H - top + 2, scale: 0.85, borderColor: ink, borderWidth: 1.4 });
      // key signature
      for (let k = 0; k < Math.abs(key); k++) page.drawText(key > 0 ? '#' : 'b', { x: mx + 26 + k * 6, y: H - (top + (key > 0 ? [0, 1.5, -0.5, 1, 2.5, 0.5][k] : [2, 0.5, 2.5, 1, 3, 1.5][k]) * gap) - 3, size: 12, font: serifB, color: ink });
      if (s === 0 && p === 0) { page.drawText('4', { x: mx + 30 + Math.abs(key) * 6, y: H - top - gap * 2 + 1, size: 15, font: serifB, color: ink }); page.drawText('4', { x: mx + 30 + Math.abs(key) * 6, y: H - top - gap * 4 + 1, size: 15, font: serifB, color: ink }); }
      if (section.marks?.[s]) page.drawText(section.marks[s], { x: mx + 4, y: H - top - 4 * gap - 18, size: 11, font: serifI, color: ink });
      if (s === 0 && section.rehearsal) { page.drawRectangle({ x: mx - 4, y: H - top + 10, width: 16, height: 16, borderColor: ink, borderWidth: 1 }); page.drawText(section.rehearsal, { x: mx, y: H - top + 14, size: 11, font: serifB, color: ink }); }
      const x0 = mx + 52 + Math.abs(key) * 6, bars = 4, bw = (W - mx - x0) / bars;
      let step = Math.floor(rnd() * 6) + 2;
      for (let b = 0; b < bars; b++) {
        if (b) L(x0 + b * bw, top, x0 + b * bw, top + 4 * gap, 0.8);
        const n = [4, 8, 8, 4, 6][Math.floor(rnd() * 5)];
        const beamed = n >= 6;
        const pts = [];
        for (let i = 0; i < n; i++) {
          step = Math.max(-3, Math.min(11, step + Math.round((rnd() - 0.5) * 4)));
          const nx = x0 + b * bw + 10 + i * (bw - 18) / n, ny = top + 4 * gap - step * gap / 2;
          page.drawEllipse({ x: nx, y: H - ny, xScale: 4.2, yScale: 3.1, color: ink, rotate: { type: 'degrees', angle: -20 } });
          // ledger lines
          for (let l = -2; l >= step; l -= 2) L(nx - 7, top + 4 * gap - l * gap / 2 + 0, nx + 7, top + 4 * gap - l * gap / 2, 0.6);
          for (let l = 10; l <= step; l += 2) L(nx - 7, top + 4 * gap - l * gap / 2, nx + 7, top + 4 * gap - l * gap / 2, 0.6);
          const up = step < 4;
          const sx = up ? nx + 3.8 : nx - 3.8, sy2 = up ? ny - 24 : ny + 24;
          L(sx, ny, sx, sy2, 0.9);
          pts.push([sx, sy2, up]);
        }
        if (beamed) for (let i = 0; i + 1 < pts.length; i += 2) {
          const [a, b2] = [pts[i], pts[i + 1]]; const yy = a[2] ? Math.min(a[1], b2[1]) : Math.max(a[1], b2[1]);
          L(a[0], yy, b2[0], yy, 3); L(a[0], a[1], a[0], yy, 0.9); L(b2[0], b2[1], b2[0], yy, 0.9);
        }
      }
      y += 4 * gap + (section.gapScale || 50);
    }
    const pn = String(p + 1); page.drawText(pn, { x: W / 2 - 3, y: 28, size: 10, font: serif, color: ink });
    page.drawText('freeScore demo — original, free to share', { x: mx, y: 28, size: 7, font: serifI, color: rgb(.5, .5, .5) });
  }
  return doc.save();
}

export async function makeDemo() {
  if (!window.PDFLib) { toast('Still loading — try again in a second'); return; }
  toast('Creating demo library…');
  const { addPdf } = await import('./importer.js');
  const etudes = await engrave({
    title: 'Twelve Little Etudes', composer: 'freeScore Ensemble', subtitle: 'for any treble instrument', seed: 7, tempoText: 'Allegretto M.M. 96',
    pages: [{ heading: 'No. 1 — Scales', marks: ['p', '', 'cresc.', 'f'], rehearsal: 'A' }, { heading: 'No. 2 — Arpeggios', rehearsal: 'B', marks: ['mf'] }, { heading: 'No. 3 — Slurs', marks: ['dolce'] }, { heading: 'No. 4 — Staccato', rehearsal: 'C' }, { heading: 'No. 5 — Long tones', systems: 7, gapScale: 70 }, { heading: 'No. 6 — Finale', marks: ['ff'], rehearsal: 'D' }],
  });
  const sonata = await engrave({
    title: 'Sonatina in G', composer: 'A. Demo (b. 2026)', subtitle: 'I. Allegro — II. Andante — III. Rondo', seed: 31, key: 1, tempoText: 'Allegro M.M. 120',
    pages: [{ rehearsal: 'A' }, { rehearsal: 'B', marks: ['', 'rit.'] }, { heading: 'II. Andante', marks: ['p espressivo'] }, { rehearsal: 'C' }, { heading: 'III. Rondo', marks: ['f'] }, { rehearsal: 'D' }, { marks: ['', '', '', 'D.C. al Fine'] }],
  });
  const hymn = await engrave({ title: 'Evening Song', composer: 'freeScore Ensemble', subtitle: 'warm-up chorale', seed: 99, key: -1, tempoText: 'Slowly M.M. 60', pages: [{ systems: 8, gapScale: 64, marks: ['mp'] }] });
  const a = (await addPdf(etudes, { name: 'Twelve Little Etudes.pdf', path: 'Demo/Etudes', meta: { genres: ['Etude'], tags: ['demo', 'technique'], key: 'C major', bpm: 96, difficulty: 2, status: 'Learning', instruments: ['Violin'] } })).score;
  const b = (await addPdf(sonata, { name: 'Sonatina in G.pdf', path: 'Demo/Repertoire', meta: { genres: ['Classical'], tags: ['demo'], key: 'G major', bpm: 120, difficulty: 3, status: 'Polishing', rating: 4 } })).score;
  const c = (await addPdf(hymn, { name: 'Evening Song.pdf', path: 'Demo/Warm-ups', meta: { genres: ['Chorale'], tags: ['demo', 'warm-up'], key: 'F major', bpm: 60, difficulty: 1, status: 'Performance-ready' } })).score;
  // Bookmarks for each etude and movement
  ['No. 1 — Scales', 'No. 2 — Arpeggios', 'No. 3 — Slurs', 'No. 4 — Staccato', 'No. 5 — Long tones', 'No. 6 — Finale'].forEach((t, i) => saveBookmark({ id: uid('b_'), scoreId: a.id, title: 'Etude ' + t, start: i + 1, end: i + 1, createdAt: Date.now() }));
  for (const [t, s, e] of [['I. Allegro', 1, 2], ['II. Andante', 3, 4], ['III. Rondo', 5, 7]]) await saveBookmark({ id: uid('b_'), scoreId: b.id, title: 'Sonatina — ' + t, start: s, end: e, createdAt: Date.now() });
  // a repeat link: D.C. on last page jumps back to page 1
  b.links = [{ id: uid('k_'), from: { uid: b.pages[6].uid, x: 0.1, y: 0.62 }, to: { uid: b.pages[0].uid, x: 0.1, y: 0.2 }, label: 'D.C.' }];
  await saveScore(b);
  const bms = [...state.bookmarks.values()].filter(x => x.scoreId === a.id).slice(0, 2);
  await saveSetlist({ id: uid('l_'), title: 'Demo Recital', folder: 'Demo', createdAt: Date.now(), sort: 'manual', smart: null,
    items: [{ type: 'score', id: c.id }, ...bms.map(x => ({ type: 'bookmark', id: x.id })), { type: 'score', id: b.id }, { type: 'placeholder', title: 'Encore (TBD)' }] });
  toast('Demo library ready — look in Library › Demo', 4000);
  const { go } = await import('./app.js');
  go({ name: 'folder', path: 'Demo' });
}
