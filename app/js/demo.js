// Builds a small demo library from real, public-domain music, so a new user can try every feature at once:
// folders, bookmarks with movements, a setlist, and a full score linked to its trumpet part.
// Every file is a Mutopia Project edition marked "Public Domain"; sources are listed in THIRD_PARTY_NOTICES.md.
import { state, uid, saveBookmark, saveSetlist, saveScore, setSetting } from './db.js';
import { toast, count } from './util.js';

const KIT = 'demo-kit/';
export async function fetchKit(file) {
  const r = await fetch(KIT + file);
  if (!r.ok) throw new Error(`Couldn’t load ${file} (HTTP ${r.status})`);
  return new Uint8Array(await r.arrayBuffer());
}

// Link two scores both ways (e.g. a full score and one of its parts), with a short label for each.
export async function linkRelated(a, b, labelA, labelB) {
  a.related = [...new Set([...(a.related || []), b.id])]; b.related = [...new Set([...(b.related || []), a.id])];
  if (labelA) a.relLabel = labelA; if (labelB) b.relLabel = labelB;
  await saveScore(a); await saveScore(b);
}

const PIECES = [
  { key: 'score', file: 'brandenburg-2-score.pdf', name: 'Brandenburg Concerto No. 2 (full score).pdf', path: 'Demo/Orchestra',
    meta: { title: 'Brandenburg Concerto No. 2 — Full Score', composers: ['J. S. Bach'], genres: ['Baroque', 'Concerto'], tags: ['demo', 'orchestra'], key: 'F major', bpm: 100, difficulty: 4, status: 'Learning' },
    marks: [['I. Allegro', 1, 20], ['II. Andante', 21, 23], ['III. Allegro assai', 24, 34]] },
  { key: 'tromba', file: 'brandenburg-2-trumpet.pdf', name: 'Brandenburg Concerto No. 2 (trumpet).pdf', path: 'Demo/Orchestra',
    meta: { title: 'Brandenburg Concerto No. 2 — Trumpet', composers: ['J. S. Bach'], genres: ['Baroque', 'Concerto'], tags: ['demo', 'orchestra', 'trumpet'], key: 'F major', bpm: 100, difficulty: 5, status: 'Learning', instruments: ['Trumpet'] },
    marks: [['I. Allegro (trumpet)', 1, 3], ['III. Allegro assai (trumpet)', 4, 5]] },
  { key: 'cello', file: 'bach-cello-suite-1.pdf', name: 'Cello Suite No. 1, BWV 1007.pdf', path: 'Demo/Strings',
    meta: { title: 'Cello Suite No. 1, BWV 1007', composers: ['J. S. Bach'], genres: ['Baroque', 'Suite'], tags: ['demo', 'strings'], key: 'G major', bpm: 72, difficulty: 3, status: 'Polishing', instruments: ['Cello'] },
    marks: [['Prélude', 1, 2], ['Allemande', 3, 3], ['Courante', 4, 4], ['Sarabande & Menuets', 5, 6], ['Gigue', 6, 6]] },
  { key: 'prelude', file: 'bach-prelude-c-bwv846.pdf', name: 'Prelude in C, BWV 846.pdf', path: 'Demo/Piano',
    meta: { title: 'Prelude in C major, BWV 846', composers: ['J. S. Bach'], genres: ['Baroque'], tags: ['demo', 'piano'], key: 'C major', bpm: 66, difficulty: 2, status: 'Performance-ready', instruments: ['Piano'] } },
  // A real printed page, not a re-engraving: G. Schirmer's edition, scanned by the Sibley Music Library
  { key: 'clementi', file: 'clementi-sonatina-op36-1.pdf', name: 'Clementi - Sonatina Op. 36 No. 1 (Schirmer).pdf', path: 'Demo/Piano',
    meta: { title: 'Sonatina in C, Op. 36 No. 1', composers: ['Muzio Clementi'], genres: ['Classical', 'Sonatina'], tags: ['demo', 'piano', 'historical edition'], key: 'C major', bpm: 132, difficulty: 2, status: 'Learning', instruments: ['Piano'], reference: 'G. Schirmer, plate 10420 (scan: Sibley Music Library, IMSLP #73600)' },
    marks: [['I. Spiritoso', 1, 1], ['II. Andante', 2, 2], ['III. Vivace', 2, 3]] },
  // Also a real printed page: the 1893 Carl Fischer plates of Arban's method, scanned by archive.org (the tour uses a modern engraving of the same studies)
  { key: 'arbanScan', file: 'arban-first-studies-fischer-1893.pdf', name: 'Arban - First Studies (Fischer 1893).pdf', path: 'Demo/Brass',
    meta: { title: 'First Studies (Fischer, 1893)', composers: ['Jean-Baptiste Arban'], genres: ['Method', 'Etude'], tags: ['demo', 'brass', 'historical edition'], difficulty: 1, status: 'Learning', instruments: ['Trumpet', 'Cornet'], reference: 'Carl Fischer, New York, 1893, plate 3654 (scan: archive.org, IMSLP #372829)' },
    marks: [['Nos. 1–6', 1, 1], ['Nos. 7–9', 2, 2], ['Nos. 10–14', 3, 3]] },
  { key: 'tallis', file: 'tallis-o-nata-lux.pdf', name: 'O nata lux.pdf', path: 'Demo/Choir',
    meta: { title: 'O nata lux de lumine', composers: ['Thomas Tallis'], genres: ['Renaissance', 'Choral'], tags: ['demo', 'choir'], key: 'F major', bpm: 60, difficulty: 2, status: 'Performance-ready', instruments: ['Choir (SATB)'] } },
];

export async function makeDemo() {
  if (!window.PDFLib) { toast('Still loading — try again in a second'); return; }
  const have = [...state.scores.values()].some(s => !s.deletedAt && (s.tags || []).includes('demo') && (s.path || '').startsWith('Demo/'));
  if (have) { const { go } = await import('./app.js'); go({ name: 'folder', path: 'Demo' }); return; }
  toast('Adding sample music…');
  const { addPdf } = await import('./importer.js');
  const S = {};
  try {
    for (const p of PIECES) {
      const sc = (await addPdf(await fetchKit(p.file), { name: p.name, path: p.path, meta: p.meta })).score;
      Object.assign(sc, p.meta); await saveScore(sc); S[p.key] = sc;
      for (const [t, s, e] of p.marks || []) await saveBookmark({ id: uid('b_'), scoreId: sc.id, title: t, start: s, end: e, createdAt: Date.now() });
    }
  } catch (e) { console.error(e); toast('Couldn’t build the demo library: ' + e.message, 5000); return; }
  // the full score and the trumpet part switch with the Related button
  await linkRelated(S.score, S.tromba, 'Full score', 'Trumpet part');
  const bm = (sc, title) => [...state.bookmarks.values()].find(x => x.scoreId === sc.id && x.title === title);
  await saveSetlist({ id: uid('l_'), title: 'Demo Recital', folder: 'Demo', createdAt: Date.now(), sort: 'manual', smart: null,
    items: [{ type: 'score', id: S.tallis.id }, { type: 'score', id: S.prelude.id }, { type: 'bookmark', id: bm(S.clementi, 'I. Spiritoso')?.id }, { type: 'bookmark', id: bm(S.cello, 'Prélude')?.id },
      { type: 'bookmark', id: bm(S.tromba, 'III. Allegro assai (trumpet)')?.id }, { type: 'placeholder', title: 'Encore (TBD)' }].filter(x => x.type === 'placeholder' || x.id) });
  toast('Sample music added: Library › Demo', 4000);
  const { go } = await import('./app.js');
  go({ name: 'folder', path: 'Demo' });
}

// Demo pieces from early versions were placeholder music made up for the demo, not real music. Remove them for good,
// including any copies already in Recently Deleted, so only real public-domain editions remain.
// Matched only by the made-up composer names those demos used, or the old tour's folder and tag.
const OLD_DEMO_COMPOSERS = new Set(['Standlight Demo', 'Standlight Ensemble', 'A. Demo (b. 2026)']);
export function oldDemoScores() {
  return [...state.scores.values()].filter(s => !s.hub &&
    ((s.composers || []).some(c => OLD_DEMO_COMPOSERS.has(c)) || (s.path === 'Lesson Demo' && (s.tags || []).includes('lesson-demo'))));
}
export async function retireOldDemo() {
  if (state.settings.oldDemoPurged) return 0;
  const old = oldDemoScores(), { purgeScore } = await import('./library.js');
  for (const s of old) await purgeScore(s);
  await setSetting('oldDemoPurged', 1);
  if (old.length) toast(`Removed ${count(old.length, 'old placeholder demo piece')}`, 5000);
  return old.length;
}
