// Guided demo tour: a 5-minute walkthrough that does every step itself. The presenter only taps Next
// and reads the short "Say" line on the card. Built for showing freeScore to a teacher in a lesson.
// Start it from Home › Demo Tour, Settings › About, or by opening the app with #tour at the end of the URL.
import { state, uid, saveScore, saveBookmark, saveSetlist, setSetting, putAnnotations } from './db.js';
import { h, icon, btn, toast, closeMenus } from './util.js';

const FOLDER = 'Lesson Demo';

// ---------- Demo content (built once, offline, all original material) ----------
async function ensureLessonDemo() {
  const ids = state.settings.lessonDemo || {};
  const alive = id => id && state.scores.get(id) && !state.scores.get(id).deletedAt;
  if (alive(ids.concert) && alive(ids.bflat) && alive(ids.etude) && state.setlists.get(ids.setlist)) return ids;
  toast('Setting up the demo (one time, a few seconds)…', 4000);
  const { addPdf } = await import('./importer.js');
  const X = await import('./musicxml.js');
  // 1. A concert-pitch MusicXML part, as a teacher or band director might send it
  const xml = await (await fetch('demo-kit/Morning%20Fanfare%20(concert%20pitch).musicxml')).text();
  const concert = (await X.importMusicXml(new File([xml], 'Morning Fanfare (concert pitch).musicxml'), FOLDER)).score;
  Object.assign(concert, { title: 'Morning Fanfare (concert pitch)', genres: ['Fanfare'], tags: ['lesson-demo'], key: 'B♭ major', bpm: 92, status: 'Learning' });
  await saveScore(concert);
  const bflat = await X.transposeCopy(concert, 2, 'B♭ instruments (trumpet)');
  bflat.title = 'Morning Fanfare (B♭ trumpet)'; bflat.key = 'C major'; bflat.bpm = 92; bflat.tags = ['lesson-demo']; await saveScore(bflat);
  // 2. A trumpet study with bookmarks (each with its own tempo), markings and a practice spot
  const { engrave } = await import('./demo.js');
  const bytes = await engrave({
    title: 'Flexibility & Tonguing Studies', composer: 'freeScore Demo', subtitle: 'for trumpet', seed: 13, key: 0, tempoText: 'Andante M.M. 72',
    pages: [{ heading: 'A — Lip Slurs', marks: ['mp', '', 'cresc.', '', 'f'], rehearsal: 'A' }, { heading: 'B — Single & Double Tonguing', rehearsal: 'B', marks: ['f', '', 'T K T K', '', 'p'] }, { heading: 'C — Long Tones', rehearsal: 'C', marks: ['pp', '', 'cresc.', '', 'dim.'], systems: 7, gapScale: 60 }],
  });
  const etude = (await addPdf(bytes, { name: 'Flexibility & Tonguing Studies.pdf', path: FOLDER, dedupe: false, meta: { genres: ['Etude'], tags: ['lesson-demo', 'technique'], key: 'C major', bpm: 72, difficulty: 3, status: 'Learning' } })).score;
  etude.pages = etude.pages || [0, 1, 2].map(i => ({ uid: 'p' + i, src: i }));
  const bA = { id: uid('b_'), scoreId: etude.id, title: 'A — Lip Slurs', start: 1, end: 1, bpm: 72, createdAt: Date.now() };
  const bB = { id: uid('b_'), scoreId: etude.id, title: 'B — Tonguing', start: 2, end: 2, bpm: 108, createdAt: Date.now() };
  const bC = { id: uid('b_'), scoreId: etude.id, title: 'C — Long Tones', start: 3, end: 3, bpm: 60, createdAt: Date.now() };
  for (const b of [bA, bB, bC]) await saveBookmark(b);
  const now = Date.now();
  etude.spots = [{ id: uid('sp_'), uid: etude.pages[1].uid, x: 0.08, y: 0.30, w: 0.55, h: 0.10, title: 'Double-tongued run', bpm: 76, start: 66, goal: 108, step: 5, createdAt: now - 3 * 864e5, lastAt: now - 864e5,
    reps: [{ at: now - 2 * 864e5, ok: true, bpm: 66 }, { at: now - 2 * 864e5, ok: true, bpm: 66 }, { at: now - 2 * 864e5, ok: true, bpm: 66 }, { at: now - 864e5, ok: false, bpm: 71 }, { at: now - 864e5, ok: true, bpm: 71 }, { at: now - 864e5, ok: true, bpm: 71 }, { at: now - 864e5, ok: true, bpm: 71 }, { at: now - 864e5, ok: true, bpm: 76 }] }];
  await saveScore(etude);
  // a few markings, as a teacher might write them
  const L = 'L1', blue = '#1a5fb4', red = '#c01c28';
  await putAnnotations({ key: `${etude.id}:${etude.pages[0].uid}`, scoreId: etude.id, uid: etude.pages[0].uid, items: [
    { t: 'stamp', s: 'breath', c: blue, z: 0.04, x: 0.52, y: 0.175, a: 1, l: L },
    { t: 'stamp', s: 'vlv13', c: blue, z: 0.045, x: 0.30, y: 0.36, a: 1, l: L },
    { t: 'stamp', s: 'vlv0', c: blue, z: 0.045, x: 0.37, y: 0.36, a: 1, l: L },
    { t: 'ink', c: red, w: 0.003, a: 1, l: L, p: ellipse(0.66, 0.46, 0.09, 0.035) },
    { t: 'text', text: 'relax — air!', x: 0.58, y: 0.515, s: 0.022, c: red, a: 1, i: true, b: false, l: L },
  ] });
  // 3. Today's lesson as a setlist
  const sl = { id: uid('l_'), title: 'Lesson — This Week', folder: FOLDER, createdAt: now, sort: 'manual', smart: null,
    items: [{ type: 'bookmark', id: bC.id }, { type: 'score', id: bflat.id }, { type: 'bookmark', id: bB.id }, { type: 'placeholder', title: 'Sight-reading' }] };
  await saveSetlist(sl);
  const out = { concert: concert.id, bflat: bflat.id, etude: etude.id, setlist: sl.id, bB: bB.id };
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
  { title: 'Meet freeScore', say: 'This is freeScore, a sheet-music app I set up on my iPad. It does what forScore does, but it’s free, works on any device, and fixes the things forScore users complain about.',
    vs: 'forScore: $25 plus a $15/year Pro subscription; Apple devices only.',
    run: async () => { await closeViewer(); (await import('./app.js')).go({ name: 'folder', path: FOLDER }); } },
  { title: 'It opens MusicXML', say: 'Say you send me a part as MusicXML, the file MuseScore, Finale and Sibelius export. freeScore engraves it into clean pages I can mark up.',
    vs: 'forScore can’t open MusicXML at all.',
    run: async () => { await openScore(S('concert').id, { page: 0 }); } },
  { title: 'One-tap transposition', say: 'It’s in concert pitch, so I tap “Transpose for… B♭ instruments” and it re-engraves the part for trumpet, key signature and all. E♭, F horn and octaves work too.',
    vs: 'forScore has no way to transpose notation.',
    run: async () => { await openScore(S('concert').id, { page: 0 }); (await import('./library.js')).transposeDialog(S('concert')); await sleep(2200); document.querySelectorAll('.sheet-wrap').forEach(e => e.remove()); await openScore(S('bflat').id, { page: 0, force: true }); toast('Re-engraved for B♭ trumpet', 2500); } },
  { title: 'Linked versions', say: 'The concert-pitch and B♭ parts are linked. The Related button switches between them at the same spot in the piece. It works for parts and full scores too.',
    vs: 'Handy for band parts and full scores, too.',
    run: async () => { await openScore(S('bflat').id, { page: 0 }); await sleep(300); const b = [...document.querySelectorAll('#viewer button')].find(x => x.title?.includes('related')); b?.click(); } },
  { title: 'Markings, made for brass', say: 'Pencil, highlighter and a stamp set for brass: stacked valve fingerings, mutes, T-K tonguing, doits and falls. The page moves down so the toolbar never covers the music, and every stroke saves instantly.',
    vs: 'Common forScore complaints: pen lag, markings that shift, toolbars covering music, extra stamps in the paid Pro tier.',
    run: async () => { closeMenus(); await openScore(S('etude').id, { page: 0, force: true }); const V = await viewer(); if (!V.V.annotating) await V.toggleAnnotate(); await sleep(500); (await import('./annotate.js')).stampPicker('Winds & Brass'); } },
  { title: 'Practice Spots', say: 'For hard passages I box them as a Practice Spot. It starts me slow, and after three clean reps in a row it bumps the tempo until I hit the goal. It also reminds me which spots I haven’t practised lately.',
    vs: 'Built-in tempo ladder: no separate practice app needed.',
    run: async () => { await closeAll(); await openScore(S('etude').id, { page: 1 }); const sc = S('etude'); const sp = (sc.spots || [])[0]; if (sp) (await import('./spots.js')).openSpot(sc, sp); } },
  { title: 'Every section has its own tempo', say: 'Each section remembers its own tempo. The metronome jumps to 108 for the tonguing study and back to 72 for the slurs as I turn pages.',
    vs: 'No more resetting the metronome at every movement.',
    run: async () => { await closeAll(); await openScore(S('etude').id, { bookmark: state.settings.lessonDemo.bB, force: true }); (await tools()).openTool('metronome', { score: S('etude') }); } },
  { title: 'Drone & tuner', say: 'For long tones there’s a drone that starts in the piece’s key, with an optional fifth and third. The tuner can show B♭ trumpet note names, so they match what’s on my page.',
    vs: 'Works offline; the drone starts in the piece’s key automatically.',
    run: async () => { await closeAll(); (await tools()).openTool('drone', { score: S('concert') }); } },
  { title: 'Performance safety', say: 'For performing, Stage Lock stops accidental taps from opening menus. Pedals have a double-turn guard, and a bookmark never traps you at its last page.',
    vs: 'Fixes two common forScore complaints: pedal double-turns, and bookmarks that stop page turns.',
    run: async () => { await closeAll(); await closeViewer(); await setSetting('stageLock', true); const sl = state.setlists.get(state.settings.lessonDemo.setlist); const L = await import('./library.js'); L.playSetlist(sl); await sleep(700); toast('Stage Lock on: try tapping the middle of the page', 3000); },
    leave: async () => { await setSetting('stageLock', false); } },
  { title: 'Nothing gets lost', say: 'One tap backs up everything, PDFs included, to iCloud, Google Drive or a USB stick. Syncing my iPad and phone keeps the newest edit of every item, and any sync can be undone.',
    vs: 'forScore’s own backups hold markings and metadata, not the PDFs; its help pages say sync changes are permanent.',
    run: async () => { await closeAll(); await closeViewer(); (await import('./app.js')).go({ name: 'backup' }); } },
  { title: 'Shared folders with you', say: 'You could even share a folder of assignments with me as a Shared Hub. Anything you add appears on my iPad automatically, and my markings stay mine. And it’s all free.',
    vs: 'Free, with no subscription; installs from Safari and works offline.',
    run: async () => { (await import('./app.js')).go({ name: 'hubs' }); } },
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
  const prev = STEPS[T.i]; if (prev?.leave && i !== T.i) await prev.leave();
  T.i = Math.max(0, Math.min(STEPS.length - 1, i));
  const st = STEPS[T.i], gen = ++GEN;
  draw(st, true);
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
