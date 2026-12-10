// Guided demo tour: a 5-minute walkthrough that does every step itself. The presenter only taps Next
// and reads the short "Say" line on the card. Built for showing freeScore to a teacher in a lesson.
// Start it from Home › Demo Tour, Settings › About, or by opening the app with #tour at the end of the URL.
import { state, uid, saveScore, saveBookmark, saveSetlist, setSetting, putAnnotations } from './db.js';
import { h, icon, btn, toast, closeMenus } from './util.js';

const FOLDER = 'Demo Tour';
// Real nested folders, as a teacher's library would have them
const ETUDES = FOLDER + '/Etudes', MINUET = FOLDER + '/Repertoire/Minuet in G';
// The pencil circle the demo video draws live (scripts/make_demo_media.py reads this): bars 2–3 of Arban No. 2,
// the first A and B fingered 1-2 and 2, as fractions of page 1. Tests check it surrounds those notes.
export const VIDEO_CIRCLE = { page: 0, cx: 0.378, cy: 0.297, rx: 0.118, ry: 0.046 };

// ---------- Demo content (built once, from real public-domain music; see THIRD_PARTY_NOTICES.md) ----------
const CONTENT_V = 4; // bump when the demo pieces change, so an older tour library is rebuilt
export async function ensureLessonDemo() {
  const ids = state.settings.lessonDemo || {};
  const alive = id => id && state.scores.get(id) && !state.scores.get(id).deletedAt;
  // v2 → v3: same pieces; the setlist now plays the two Arban bookmarks before the MusicXML part
  if (ids.v === 2 && state.setlists.get(ids.setlist)) {
    const sl = state.setlists.get(ids.setlist), rank = it => it.type === 'bookmark' ? 0 : it.type === 'score' ? 1 : 2;
    sl.items = [...sl.items].sort((a, b) => rank(a) - rank(b)); await saveSetlist(sl);
    ids.v = 3; await setSetting('lessonDemo', { ...ids });
  }
  // v3 → v4: same pieces, moved from one flat folder into nested folders
  if (ids.v === 3) {
    for (const [k, to] of [['etude', ETUDES], ['concert', MINUET], ['bflat', MINUET]]) { const sc = state.scores.get(ids[k]); if (sc && sc.path === FOLDER) { sc.path = to; await saveScore(sc); } }
    ids.v = 4; await setSetting('lessonDemo', { ...ids });
  }
  if (ids.v === CONTENT_V && alive(ids.concert) && alive(ids.bflat) && alive(ids.etude) && state.setlists.get(ids.setlist)) return ids;
  toast('Setting up the demo (one time, a few seconds)…', 4000);
  const { addPdf } = await import('./importer.js');
  const X = await import('./musicxml.js');
  const { fetchKit } = await import('./demo.js');
  // 1. A concert-pitch MusicXML melody: the Minuet in G, BWV Anh. 114 (attr. Petzold), public domain
  const xml = new TextDecoder().decode(await fetchKit('minuet-in-g-concert.musicxml'));
  const concert = (await X.importMusicXml(new File([xml], 'Minuet in G (concert pitch).musicxml'), MINUET)).score;
  Object.assign(concert, { title: 'Minuet in G (concert pitch)', composers: ['Christian Petzold (attr.)'], genres: ['Baroque', 'Minuet'], tags: ['lesson-demo'], key: 'G major', bpm: 112, status: 'Learning' });
  await saveScore(concert);
  const bflat = await X.transposeCopy(concert, 2, 'B♭ instruments (trumpet)');
  bflat.title = 'Minuet in G (B♭ trumpet)'; bflat.key = 'A major'; bflat.bpm = 112; bflat.tags = ['lesson-demo']; await saveScore(bflat);
  // 2. Arban's First Studies for cornet/trumpet, with bookmarks (each with its own tempo), markings and a practice spot
  const etude = (await addPdf(await fetchKit('arban-first-studies.pdf'), { name: 'Arban - First Studies.pdf', path: ETUDES, dedupe: false, meta: { genres: ['Etude'], tags: ['lesson-demo', 'technique'], key: 'C major', bpm: 60, difficulty: 2, status: 'Learning', instruments: ['Trumpet'] } })).score;
  Object.assign(etude, { title: 'Arban — First Studies', composers: ['J.-B. Arban'] });
  const bA = { id: uid('b_'), scoreId: etude.id, title: 'Nos. 1–5 — Long notes', start: 1, end: 1, bpm: 60, createdAt: Date.now() };
  const bB = { id: uid('b_'), scoreId: etude.id, title: 'No. 28 — Staccato', start: 8, end: 9, bpm: 108, createdAt: Date.now() };
  const bC = { id: uid('b_'), scoreId: etude.id, title: 'No. 48', start: 15, end: 15, bpm: 92, createdAt: Date.now() };
  for (const b of [bA, bB, bC]) await saveBookmark(b);
  const now = Date.now();
  etude.spots = [{ id: uid('sp_'), uid: etude.pages[7].uid, x: 0.11, y: 0.668, w: 0.85, h: 0.077, title: 'No. 28, first line', bpm: 76, start: 66, goal: 108, step: 5, createdAt: now - 3 * 864e5, lastAt: now - 864e5,
    reps: [{ at: now - 2 * 864e5, ok: true, bpm: 66 }, { at: now - 2 * 864e5, ok: true, bpm: 66 }, { at: now - 2 * 864e5, ok: true, bpm: 66 }, { at: now - 864e5, ok: false, bpm: 71 }, { at: now - 864e5, ok: true, bpm: 71 }, { at: now - 864e5, ok: true, bpm: 71 }, { at: now - 864e5, ok: true, bpm: 71 }, { at: now - 864e5, ok: true, bpm: 76 }] }];
  await saveScore(etude);
  // markings measured against the printed staves (see tests): circle the accented D's in No. 1, bars 7–8, and a note above No. 2
  const L = 'L1', red = '#c01c28';
  await putAnnotations({ key: `${etude.id}:${etude.pages[0].uid}`, scoreId: etude.id, uid: etude.pages[0].uid, items: [
    { t: 'ink', c: red, w: 0.003, a: 1, l: L, p: ellipse(0.778, 0.108, 0.094, 0.046) },
    { t: 'text', text: 'relax — air!', x: 0.12, y: 0.228, s: 0.022, c: red, a: 1, i: true, b: false, l: L },
  ] });
  // 3. This week's practice as a setlist
  const sl = { id: uid('l_'), title: 'This Week', folder: FOLDER, createdAt: now, sort: 'manual', smart: null,
    items: [{ type: 'bookmark', id: bA.id }, { type: 'bookmark', id: bB.id }, { type: 'score', id: bflat.id }, { type: 'placeholder', title: 'Sight-reading' }] };
  await saveSetlist(sl);
  const out = { v: CONTENT_V, concert: concert.id, bflat: bflat.id, etude: etude.id, setlist: sl.id, bB: bB.id };
  await setSetting('lessonDemo', out);
  return out;
}
function ellipse(cx, cy, rx, ry) { const p = []; for (let i = 0; i <= 40; i++) { const a = i / 40 * Math.PI * 2; p.push(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, .5); } return p; }

// ---------- Helpers ----------
// Each step's demo runs asynchronously. If the presenter taps Next/Back (or End) while one is still running,
// the old run must stop instead of carrying on over the new step: every pause checks it is still current.
let GEN = 0;
class Superseded extends Error { }
const sleep = ms => { const g = GEN; return new Promise((res, rej) => setTimeout(() => g === GEN ? res() : rej(new Superseded()), ms)); };
const viewer = () => import('./viewer.js');
const tools = () => import('./tools.js');
// Shared by overlapping callers (e.g. End then a new step), so annotation is switched off once, not toggled twice.
let closing = null;
function closeAll() {
  return closing ||= (async () => {
    const T = await tools(); ['metronome', 'drone', 'tuner', 'piano', 'spot'].forEach(p => T.closePanel(p));
    document.querySelectorAll('.sheet-wrap').forEach(e => e.remove()); closeMenus(); // menus come with an invisible tap-catching shade
    const V = await viewer();
    if (V.V.open && V.V.annotating) await V.toggleAnnotate();
  })().finally(() => { closing = null; });
}
async function openScore(id, ctx = {}) { const V = await viewer(); V.V.chromePinned = true; /* keep the bars visible while presenting */ if (V.V.open && V.V.score?.id === id && !ctx.force) { if (ctx.page != null) await V.goPage(ctx.page); return; } await V.openScore(id, ctx); await sleep(500); }
async function closeViewer() { const V = await viewer(); if (V.V.open) V.closeViewer(); await sleep(200); }
const S = id => state.scores.get(state.settings.lessonDemo?.[id]);

// ---------- Steps ----------
// say: what to tell your teacher (keep it short); vs: the forScore comparison, for reference.
const STEPS = [
  { title: 'Meet freeScore', say: 'This is freeScore, a sheet-music reader for the PDFs I already play from. My music sits in real folders inside folders, like the Files app, and importing a zip, a folder or a Google Drive folder keeps its structure. It’s free and works offline with no account.',
    vs: 'forScore organizes scores by metadata, setlists and separate libraries; its folders are for setlists, not scores. forScore: $25 plus a $15/year Pro subscription; Apple devices only.',
    run: async () => { await closeViewer(); const A = await import('./app.js'); A.revealFolder(MINUET); A.go({ name: 'folder', path: FOLDER }); } },
  { title: 'Page turns you can trust', say: 'On stage I turn pages with a tap or a pedal. Stage Lock stops accidental taps from opening menus, pedals have a double-turn guard, and a bookmark never traps you at its last page.',
    vs: 'Fixes two common forScore complaints: pedal double-turns, and bookmarks that stop page turns.',
    run: async () => { await closeAll(); await closeViewer(); await setSetting('stageLock', true); const sl = state.setlists.get(state.settings.lessonDemo.setlist); const L = await import('./library.js'); L.playSetlist(sl); await sleep(700); toast('Stage Lock on: try tapping the middle of the page', 3000); },
    leave: async () => { await setSetting('stageLock', false); } },
  { title: 'Markings, made for brass', say: 'Pencil, highlighter and a stamp set for brass: stacked valve fingerings, mutes, T-K tonguing, doits and falls. The page moves down so the toolbar never covers the music, and every stroke saves instantly.',
    vs: 'Common forScore complaints: pen lag, markings that shift, toolbars covering music, extra stamps in the paid Pro tier.',
    run: async () => { closeMenus(); await openScore(S('etude').id, { page: 0, force: true }); const V = await viewer(); if (!V.V.annotating) await V.toggleAnnotate(); await sleep(500); (await import('./annotate.js')).stampPicker('Winds & Brass'); } },
  { title: 'Every section has its own tempo', say: 'Each section remembers its own tempo. The metronome jumps to 108 for Arban No. 28 and back to 60 for the long-note studies as I turn pages.',
    vs: 'No more resetting the metronome at every movement.',
    run: async () => { await closeAll(); await openScore(S('etude').id, { bookmark: state.settings.lessonDemo.bB, force: true }); (await tools()).openTool('metronome', { score: S('etude') }); } },
  { title: 'Practice Spots', say: 'For hard passages I box them as a Practice Spot. It starts me slow, and after three clean reps in a row it offers the next tempo step, up to my goal. It also shows when I last worked on each spot.',
    vs: 'Built-in tempo ladder: no separate practice app needed.',
    run: async () => { await closeAll(); await openScore(S('etude').id, { page: 7 }); const sc = S('etude'); const sp = (sc.spots || [])[0]; if (sp) (await import('./spots.js')).openSpot(sc, sp); } },
  { title: 'Drone & tuner', say: 'For long tones there’s a drone that starts in the piece’s key, with an optional fifth and third. The tuner can show B♭ trumpet note names, so they match what’s on my page.',
    vs: 'Works offline; the drone starts in the piece’s key automatically.',
    run: async () => { await closeAll(); (await tools()).openTool('drone', { score: S('etude') }); } },
  { title: 'Nothing gets lost', say: 'One tap backs up everything, PDFs included, to iCloud, Google Drive or a USB stick. Syncing my iPad and phone keeps the newest edit of every item, and any sync can be undone.',
    vs: 'forScore’s own backups hold markings and metadata, not the PDFs; its help pages say sync changes are permanent.',
    run: async () => { await closeAll(); await closeViewer(); (await import('./app.js')).go({ name: 'backup' }); } },
  { title: 'Got a MusicXML? One-tap transposition', say: 'If a part does come as MusicXML (from MuseScore, Finale or Sibelius), freeScore engraves it and can transpose it in one tap. Here the Minuet in G goes from concert pitch to B♭ trumpet, linked to the original.',
    vs: 'A bonus: forScore can’t open or transpose MusicXML.',
    run: async () => { await openScore(S('concert').id, { page: 0 }); (await import('./library.js')).transposeDialog(S('concert')); await sleep(2200); document.querySelectorAll('.sheet-wrap').forEach(e => e.remove()); await openScore(S('bflat').id, { page: 0, force: true }); toast('Re-engraved for B♭ trumpet', 2500); } },
  { title: 'Shared folders with you', say: 'You could even share a folder of assignments with me as a Shared Hub. Anything you add appears on my iPad automatically, and my markings stay mine. And it’s all free.',
    vs: 'Free, with no subscription; installs from Safari and works offline.',
    run: async () => { await closeAll(); await closeViewer(); (await import('./app.js')).go({ name: 'hubs' }); } },
];

// ---------- Card UI ----------
let T = null;
export async function startTour(at = 0) {
  if (T) endTour();
  try { await ensureLessonDemo(); } catch (e) { console.error(e); toast('Could not build the demo: ' + e.message, 5000); return; }
  T = { i: -1, el: h('div', { class: 'tour-card' }) };
  document.body.append(T.el);
  goStep(at);
}
export function endTour() {
  if (!T) return;
  GEN++; const leave = STEPS[T.i]?.leave; T.el.remove(); T = null; leave && leave();
  viewer().then(V => { V.V.chromePinned = false; });
  closeAll();
}
async function goStep(i) {
  if (!T) return;
  const prev = STEPS[T.i], from = T.i;
  T.i = Math.max(0, Math.min(STEPS.length - 1, i));
  const st = STEPS[T.i], gen = ++GEN;
  draw(st, true); // show the new step as busy at once, before the old one winds down
  if (prev?.leave && T.i !== from) await prev.leave();
  const before = T.running; if (before) await before; // let an interrupted step wind down first
  if (!T || gen !== GEN) return;
  T.running = Promise.resolve().then(st.run).catch(e => { if (!(e instanceof Superseded)) console.error(e); });
  await T.running;
  if (T && gen === GEN) draw(st, false); // a newer step owns the card now
}
function draw(st, busy) {
  const n = T.i + 1, N = STEPS.length, last = n === N;
  T.el.classList.toggle('min', !!T.min);
  T.el.replaceChildren(
    h('div', { class: 'tc-head', onclick: () => { T.min = !T.min; draw(st, busy); } },
      h('span', { class: 'tc-step' }, `Demo ${n}/${N}`), h('b', { class: 'grow' }, st.title), icon(T.min ? 'fwd' : 'close', 14, 'muted')),
    T.min ? null : [
      h('div', { class: 'tc-say' }, h('span', { class: 'tc-lbl' }, 'Say'), st.say),
      h('div', { class: 'tc-vs' }, st.vs),
      h('div', { class: 'tc-dots' }, STEPS.map((_, k) => h('i', { class: k === T.i ? 'on' : '', onclick: () => goStep(k) }))),
      h('div', { class: 'row gap' },
        btn('End', () => endTour(), { class: 'sm ghost' }), h('span', { class: 'grow' }),
        n > 1 ? btn('Back', () => goStep(T.i - 1), { class: 'sm', icon: 'back' }) : null,
        btn(busy ? 'Working…' : last ? 'Finish' : 'Next', () => last ? (endTour(), toast('Demo finished — thanks for watching!', 3000)) : goStep(T.i + 1), { class: 'sm primary' }))]);
}
if (location.hash === '#tour') setTimeout(() => startTour(), 1500);
