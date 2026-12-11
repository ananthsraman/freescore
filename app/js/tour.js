// Guided tour: a few minutes on the main features, shown on real public-domain demo music. Each step sets
// itself up; you read the card and tap Next.
// Start it from Home › Demo Tour, Settings › About, or by opening the app with #tour at the end of the URL.
import { db, state, uid, saveScore, saveBookmark, saveSetlist, setSetting, putAnnotations, saveJournal, deleteJournal } from './db.js';
import { h, icon, btn, toast, closeMenus } from './util.js';

const FOLDER = 'Demo Tour';
// Real nested folders, as a teacher's library would have them
const ETUDES = FOLDER + '/Etudes', MINUET = FOLDER + '/Repertoire/Minuet in G';
// The pencil circle the demo video draws live (scripts/make_demo_media.py reads this): bars 2–3 of Arban No. 2,
// the first A and B fingered 1-2 and 2, as fractions of page 1. Tests check it surrounds those notes.
export const VIDEO_CIRCLE = { page: 0, cx: 0.378, cy: 0.297, rx: 0.118, ry: 0.046 };

// ---------- Demo content (built once, from real public-domain music; see THIRD_PARTY_NOTICES.md) ----------
const CONTENT_V = 6; // bump when the demo pieces or markings change: older tour copies are removed and rebuilt
export async function ensureLessonDemo() {
  const ids = state.settings.lessonDemo || {};
  const alive = id => id && state.scores.get(id) && !state.scores.get(id).deletedAt;
  if (ids.v === CONTENT_V && alive(ids.concert) && alive(ids.bflat) && alive(ids.etude) && state.setlists.get(ids.setlist)) return ids;
  toast('Setting up the demo (one time, a few seconds)…', 4000);
  await removeTourCopies();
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
  // 4. Lesson notes in the journal, linked to the etude: typed, plus a handwritten crescendo hairpin
  const wob = (x0, y0, x1, y1, n = 24) => { const p = []; for (let i = 0; i <= n; i++) { const t = i / n; p.push(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t + Math.sin(t * 9) * 1.5), Math.round(45 + 30 * Math.sin(t * Math.PI))); } return p; };
  const jr = { id: uid('j_'), createdAt: now - 2 * 864e5, updatedAt: now - 2 * 864e5, inkH: 420, scores: [etude.id],
    text: 'Lesson notes\nNo. 28: lighter tongue; the air carries the staccato. Spot at 76, up from 66.\nLong notes: a crescendo through each one, like this:',
    ink: [{ w: 4, pts: wob(90, 110, 560, 55) }, { w: 4, pts: wob(90, 110, 560, 165) }] };
  await saveJournal(jr); jr.updatedAt = jr.createdAt; await db.put('journal', jr); // written at that lesson, not now
  const out = { v: CONTENT_V, concert: concert.id, bflat: bflat.id, etude: etude.id, setlist: sl.id, bB: bB.id, journal: jr.id };
  await setSetting('lessonDemo', out);
  return out;
}
// Remove every earlier copy of the tour's own pieces (tagged lesson-demo) and its setlist, so a rebuild never leaves
// stale copies with out-of-date markings behind. Only scores the tour itself created carry that tag.
export async function removeTourCopies() {
  const { purgeScore } = await import('./library.js');
  for (const s of [...state.scores.values()]) if ((s.tags || []).includes('lesson-demo') && !s.hub) await purgeScore(s);
  const jid = state.settings.lessonDemo?.journal; if (jid && state.journal.has(jid)) await deleteJournal(jid);
  for (const l of [...state.setlists.values()]) if (l.folder === FOLDER && l.title === 'This Week') { state.setlists.delete(l.id); await db.del('setlists', l.id); }
}
function ellipse(cx, cy, rx, ry) { const p = []; for (let i = 0; i <= 40; i++) { const a = i / 40 * Math.PI * 2; p.push(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, .5); } return p; }

// ---------- Helpers ----------
// Each step's demo runs asynchronously. If you tap Next/Back (or End) while one is still running,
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
    const T = await tools(); ['metronome', 'drone', 'tuner', 'piano', 'spot', 'takes', 'journal'].forEach(p => T.closePanel(p));
    document.querySelectorAll('.sheet-wrap').forEach(e => e.remove()); closeMenus(); // menus come with an invisible tap-catching shade
    const V = await viewer();
    if (V.V.open && V.V.annotating) await V.toggleAnnotate();
  })().finally(() => { closing = null; });
}
async function openScore(id, ctx = {}) { const V = await viewer(); V.V.chromePinned = true; /* keep the bars visible while presenting */ if (V.V.open && V.V.score?.id === id && !ctx.force) { if (ctx.page != null) await V.goPage(ctx.page); return; } await V.openScore(id, ctx); await sleep(500); }
async function closeViewer() { const V = await viewer(); if (V.V.open) V.closeViewer(); await sleep(200); }
const S = id => state.scores.get(state.settings.lessonDemo?.[id]);

// ---------- Steps ----------
// Each step shows one feature on the demo music and explains it in a sentence or two.
const STEPS = [
  { title: 'Your library',
    text: 'Your music lives in real folders inside folders, like the Files app. Importing a zip, a folder or a Google Drive folder keeps its structure. Standlight is free, works offline and needs no account.',
    run: async () => { await closeViewer(); const A = await import('./app.js'); A.revealFolder(MINUET); A.go({ name: 'folder', path: FOLDER }); } },
  { title: 'Page turns you can trust',
    text: 'Turn pages with a tap, a swipe, a Bluetooth pedal or a MIDI pedal. Stage Lock keeps stray taps from opening menus while you play, the double-turn guard ignores a bouncy pedal, and a bookmark never traps you at its last page.',
    run: async () => { await closeAll(); await closeViewer(); await setSetting('stageLock', true); const sl = state.setlists.get(state.settings.lessonDemo.setlist); const L = await import('./library.js'); L.playSetlist(sl); await sleep(700); toast('Stage Lock is on: a tap in the middle of the page doesn’t open menus', 3000); },
    leave: async () => { await setSetting('stageLock', false); } },
  { title: 'Markings',
    text: 'Pencil, highlighter, text and about 160 stamps, including brass fingerings, mutes, T-K tonguing, doits and falls. The page moves so the toolbar never covers the music, and every stroke is saved the moment you lift the pen.',
    run: async () => { closeMenus(); await openScore(S('etude').id, { page: 0, force: true }); const V = await viewer(); if (!V.V.annotating) await V.toggleAnnotate(); await sleep(500); (await import('./annotate.js')).stampPicker('Winds & Brass'); } },
  { title: 'A tempo for every section',
    text: 'Each bookmark or movement keeps its own tempo. The metronome switches to 108 for Arban No. 28 and back to 60 for the long-note studies as you turn pages.',
    run: async () => { await closeAll(); await openScore(S('etude').id, { bookmark: state.settings.lessonDemo.bB, force: true }); (await tools()).openTool('metronome', { score: S('etude') }); } },
  { title: 'Practice Spots',
    text: 'Box a hard passage as a Practice Spot. It starts slow, and after three clean reps in a row it shows the next tempo step, up to your goal. Each spot shows when you last worked on it.',
    run: async () => { await closeAll(); await openScore(S('etude').id, { page: 7 }); const sc = S('etude'); const sp = (sc.spots || [])[0]; if (sp) (await import('./spots.js')).openSpot(sc, sp); } },
  { title: 'Takes',
    text: 'Record yourself playing the whole piece or any section. Each take remembers your page turns, so playback turns the pages with you. Star your best take, add a note, and compare it with your latest.',
    run: async () => { await closeAll(); await openScore(S('etude').id, { bookmark: state.settings.lessonDemo.bB, force: true }); (await import('./takes.js')).openTakes(S('etude')); } },
  { title: 'Lesson notes',
    text: 'The Journal holds your own notes, typed or handwritten with an Apple Pencil or a finger, and linked to pieces. In the reader it opens beside the music with that piece’s earlier entries. An entry can be shared or exported, and it travels with backups and syncs.',
    run: async () => { await closeAll(); await openScore(S('etude').id, { bookmark: state.settings.lessonDemo.bB, force: true }); const jid = state.settings.lessonDemo.journal; (await import('./journal.js')).openJournalPanel(S('etude'), state.journal.get(jid) || null); } },
  { title: 'Drone & tuner',
    text: 'For long tones, a drone starts in the piece’s key, with an optional fifth and third. The tuner can show B♭ trumpet note names, so they match the page.',
    run: async () => { await closeAll(); (await tools()).openTool('drone', { score: S('etude') }); } },
  { title: 'Practice log',
    text: 'The practice log adds up the time you spend on each piece and shows your progress toward any goals you set, plus the pieces you haven’t played in a while.',
    run: async () => { await closeAll(); await closeViewer(); (await import('./app.js')).go({ name: 'dashboard' }); } },
  { title: 'Find Music',
    text: 'Search free public-domain libraries (IMSLP, Mutopia, OpenScore and CPDL) and import straight into your folders. Sample Music on the Home screen adds a few real public-domain editions to try.',
    run: async () => { await closeAll(); await closeViewer(); (await import('./app.js')).go({ name: 'imslp' }); } },
  { title: 'Nothing gets lost',
    text: 'One tap backs up everything, PDFs included, to iCloud Drive, Google Drive or a USB stick, with an optional password. Syncing two devices keeps the newest edit of every item, and any sync can be undone.',
    run: async () => { await closeAll(); await closeViewer(); (await import('./app.js')).go({ name: 'backup' }); } },
  { title: 'MusicXML transposition',
    text: 'A part that comes as MusicXML (from MuseScore, Finale or Sibelius) is engraved for you and transposes in one tap. Here the Minuet in G goes from concert pitch to B♭ trumpet, linked to the original.',
    run: async () => { await openScore(S('concert').id, { page: 0 }); (await import('./library.js')).transposeDialog(S('concert')); await sleep(2200); document.querySelectorAll('.sheet-wrap').forEach(e => e.remove()); await openScore(S('bflat').id, { page: 0, force: true }); toast('Re-engraved for B♭ trumpet', 2500); } },
  { title: 'Shared Hubs',
    text: 'A teacher or ensemble can share a folder from Google Drive, Dropbox or OneDrive as a Shared Hub. New parts just appear in your library, and your markings stay yours.',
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
      h('span', { class: 'tc-step' }, `Tour ${n}/${N}`), h('b', { class: 'grow' }, st.title), icon(T.min ? 'fwd' : 'close', 14, 'muted')),
    T.min ? null : [
      h('div', { class: 'tc-text' }, st.text),
      h('div', { class: 'tc-dots', role: 'group', 'aria-label': 'Tour steps' }, STEPS.map((s, k) => h('i', { class: k === T.i ? 'on' : '', 'aria-label': `Step ${k + 1} of ${STEPS.length}: ${s.title}`, 'aria-current': k === T.i ? 'step' : null, onclick: () => goStep(k) }))),
      h('div', { class: 'row gap' },
        btn('End', () => endTour(), { class: 'sm ghost' }), h('span', { class: 'grow' }),
        n > 1 ? btn('Back', () => goStep(T.i - 1), { class: 'sm', icon: 'back' }) : null,
        btn(busy ? 'Working…' : last ? 'Finish' : 'Next', () => last ? (endTour(), toast('That’s the tour. The demo music stays in Library › Demo Tour.', 3500)) : goStep(T.i + 1), { class: 'sm primary' }))]);
}
if (location.hash === '#tour') setTimeout(() => startTour(), 1500);
export const __steps = () => STEPS; // for tests
