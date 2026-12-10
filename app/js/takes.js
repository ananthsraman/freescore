// Takes: record yourself playing the whole piece or one section (a bookmark or movement), and keep track of every take.
// Each take remembers its section, the metronome tempo if it was running, and which page you were on when, so playback
// can turn the pages along with you. Star the best take per section, add a note, and compare the latest with the best.
// Takes are ordinary recordings on the score (audio[] with kind "recording"), so backups, sync and older recordings
// all keep working. Nothing records unless you tap Record.
import { state, uid, saveScore, putFile, getFileBlob, db } from './db.js';
import { h, btn, toast, fmtDur, fmtAgo, menu, promptDlg, confirmDlg } from './util.js';

export const WHOLE = 'whole';
/** The sections a take can cover: the whole piece, then every bookmark on the score in page order. */
export function sectionsFor(sc) {
  const bms = [...state.bookmarks.values()].filter(b => b.scoreId === sc.id).sort((a, b) => a.start - b.start || a.end - b.end);
  return [{ id: WHOLE, title: 'Whole piece', start: 1, end: sc.pageCount || sc.pages?.length || 1 }, ...bms.map(b => ({ id: b.id, title: b.title, start: b.start, end: b.end }))];
}
/** The section that fits where you are: the narrowest bookmark containing this page (0-based), else the whole piece. */
export function sectionAt(sc, page) {
  const fits = sectionsFor(sc).slice(1).filter(s => page + 1 >= s.start && page + 1 <= s.end).sort((a, b) => (a.end - a.start) - (b.end - b.start));
  return fits[0] || sectionsFor(sc)[0];
}
const sectionOf = t => t.section?.id || WHOLE;
export const takesFor = (sc, sectionId) => (sc.audio || []).filter(a => a.kind === 'recording' && (sectionId == null || sectionOf(a) === sectionId)).sort((a, b) => (a.at || 0) - (b.at || 0));
/** Groups for the list: each section that has takes (sections without takes are left out), newest take last. */
export function grouped(sc) {
  const out = []; const known = new Set();
  for (const s of sectionsFor(sc)) { known.add(s.id); const ts = takesFor(sc, s.id); if (ts.length) out.push({ section: s, takes: ts }); }
  const orphans = takesFor(sc).filter(t => !known.has(sectionOf(t))); // its bookmark was deleted: keep the take, under its saved name
  for (const t of orphans) { let g = out.find(g => g.section.id === sectionOf(t)); if (!g) out.push(g = { section: { id: sectionOf(t), title: t.section?.title || 'Section' }, takes: [] }); g.takes.push(t); }
  return out;
}
export async function saveTake(sc, { blob, dur, section, pages = [], bpm = null }) {
  const n = takesFor(sc, section.id).length + 1;
  const name = `${section.title} · take ${n}`;
  const fileId = await putFile(blob, name);
  const t = { id: uid('a'), fileId, name, kind: 'recording', dur: Math.round(dur * 10) / 10, at: Date.now(), section: { id: section.id, title: section.title }, pages, bpm };
  sc.audio = [...(sc.audio || []), t]; await saveScore(sc); return t;
}
/** Star a take as the best for its section (only one per section); starring it again clears it. */
export async function toggleBest(sc, t) {
  const on = !t.best;
  for (const o of takesFor(sc, sectionOf(t))) o.best = false;
  t.best = on; await saveScore(sc);
}
export async function deleteTake(sc, t) { sc.audio = (sc.audio || []).filter(a => a.id !== t.id); await db.del('files', t.fileId); await saveScore(sc); }
/** What "Compare" plays: the latest take, then the best one (or the first, if none is starred). */
export function compareQueue(sc, sectionId) {
  const ts = takesFor(sc, sectionId); if (ts.length < 2) return ts.slice(-1);
  const latest = ts[ts.length - 1], best = ts.find(t => t.best && t !== latest);
  return [latest, best || ts[0]];
}
/** The page (0-based) the player was on at `sec` seconds into the take, or null if pages weren't recorded. */
export function pageAt(t, sec) {
  if (!t.pages?.length) return null;
  let p = t.pages[0][1];
  for (const [at, page] of t.pages) { if (at <= sec) p = page; else break; }
  return p;
}

// ---------- Recording and playback ----------
const R = { rec: null, stream: null, chunks: [], start: 0, pages: [], onPage: null, player: null, playing: null, follow: true };
const label = t => [t.bpm ? `${t.bpm} BPM` : null, fmtDur(t.dur || 0), fmtAgo(t.at)].filter(Boolean).join(' · ');
const mic = () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });

async function startRec(section) {
  const T = await import('./tools.js'), V = await import('./viewer.js');
  T.setAudioSession('play-and-record');
  R.stream = await mic();
  const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
  R.rec = new MediaRecorder(R.stream, mime ? { mimeType: mime } : undefined);
  R.chunks = []; R.rec.ondataavailable = e => e.data.size && R.chunks.push(e.data);
  if (V.V.open && V.V.page !== section.start - 1) await V.goPage(section.start - 1); // a take starts at the top of its section
  R.start = performance.now(); R.pages = [[0, V.V.open ? V.V.page : section.start - 1]];
  R.onPage = e => R.pages.push([Math.round((performance.now() - R.start) / 100) / 10, e.detail.page]);
  window.addEventListener('fs:pagechange', R.onPage);
  R.rec.start(500);
}
async function stopRec() {
  const rec = R.rec; R.rec = null;
  window.removeEventListener('fs:pagechange', R.onPage); R.onPage = null;
  await new Promise(r => { rec.onstop = r; rec.stop(); });
  R.stream.getTracks().forEach(t => t.stop()); R.stream = null;
  (await import('./tools.js')).setAudioSession('playback');
  return { blob: new Blob(R.chunks, { type: rec.mimeType || 'audio/mp4' }), dur: (performance.now() - R.start) / 1000, pages: R.pages };
}
function stopPlayback() { if (R.player) { R.player.pause(); URL.revokeObjectURL(R.player.src); } R.player = null; R.playing = null; }
async function play(list, onChange) {
  stopPlayback(); const run = {}; R.playing = run;
  const V = await import('./viewer.js');
  for (const t of list) {
    if (R.playing !== run) return;
    const blob = await getFileBlob(t.fileId); if (!blob) continue;
    const a = new Audio(URL.createObjectURL(blob)); R.player = a; run.take = t; onChange();
    if (R.follow && t.pages?.length && V.V.open) {
      let last = -1;
      a.ontimeupdate = () => { const p = pageAt(t, a.currentTime); if (p != null && p !== last && p !== V.V.page) V.goPage(p); last = p; };
    }
    await new Promise(r => { a.onended = a.onerror = r; a.play().catch(r); });
    URL.revokeObjectURL(a.src);
  }
  if (R.playing === run) { R.player = null; R.playing = null; onChange(); }
}

/** The Takes panel for a score (opened from the reader's … menu, or the Recorder with a score open). */
export async function openTakes(sc) {
  const T = await import('./tools.js'), V = await import('./viewer.js');
  T.closePanel('takes');
  const body = h('div', { class: 'takes-panel' });
  T.floatingPanel('takes', 'Takes', body, { width: 360, onClose: () => { stopPlayback(); if (R.rec) stopRec().then(r => r.dur >= 0.5 && saveTake(sc, { ...r, section: chosen })); } });
  let chosen = sectionAt(sc, V.V.open && V.V.score?.id === sc.id ? V.V.page : 0), timer = 0;
  const draw = () => {
    if (!body.isConnected && body.childElementCount) { stopPlayback(); return; }
    const sections = sectionsFor(sc);
    if (!sections.some(s => s.id === chosen.id)) chosen = sections[0];
    const pick = h('select', { 'data-fk': 'pick', 'aria-label': 'What to record', disabled: !!R.rec, onchange: e => { chosen = sections.find(s => s.id === e.target.value); draw(); } },
      sections.map(s => h('option', { value: s.id, selected: s.id === chosen.id }, s.id === WHOLE ? 'Whole piece' : `${s.title} (p. ${s.start}${s.end > s.start ? '–' + s.end : ''})`)));
    const recLabel = () => R.rec ? `■ Stop · ${fmtDur((performance.now() - R.start) / 1000)}` : '● Record';
    const recBtn = btn(recLabel(), async () => {
      if (R.rec) { clearInterval(timer); const r = await stopRec(); if (r.dur >= 0.5) { const t = await saveTake(sc, { ...r, section: chosen, bpm: T.isMetronomeRunning() ? T.metronomeBpm() : null }); toast(`Saved ${t.name}`); } draw(); return; }
      stopPlayback();
      try { await startRec(chosen); } catch { return toast('Microphone permission is needed to record'); }
      timer = setInterval(() => { if (!R.rec || !body.isConnected) return clearInterval(timer); const s = body.querySelector('[data-fk="rec"] span'); if (s) s.textContent = recLabel(); }, 1000); draw();
    }, { class: 'primary' + (R.rec ? ' danger' : ''), title: 'Record yourself playing this section' });
    recBtn.dataset.fk = 'rec';
    const groups = grouped(sc);
    const fk = body.contains(document.activeElement) ? document.activeElement.dataset.fk : null;
    body.replaceChildren(
      h('label', { class: 'field' }, 'What are you recording?', pick),
      h('div', { class: 'row gap', style: { margin: '10px 0' } }, recBtn,
        h('label', { class: 'row gap small muted', title: 'While a take plays, the reader turns to the pages you were on' }, h('input', { type: 'checkbox', 'data-fk': 'follow', checked: R.follow, onchange: e => { R.follow = e.target.checked; } }), 'Pages follow playback')),
      groups.length ? null : h('div', { class: 'small muted' }, 'No takes yet. Pick the whole piece or a section, tap Record and play. Turn pages as usual: each take remembers where you were.'),
      ...groups.map(({ section, takes }) => {
        const best = takes.find(t => t.best);
        return h('div', { class: 'takes-group' },
          h('div', { class: 'row gap' }, h('b', { class: 'grow' }, section.title), h('span', { class: 'small muted' }, `${takes.length} take${takes.length > 1 ? 's' : ''}${best ? ' · ★ ' + fmtAgo(best.at) : ''}`),
            takes.length > 1 ? keyed(btn('⇄ Compare', () => play(compareQueue(sc, section.id), draw), { class: 'sm', title: best ? 'Play the latest take, then your best' : 'Play the latest take, then the first' }), 'cmp-' + section.id) : null),
          h('div', { class: 'list' }, takes.slice().reverse().map(t => {
            const playing = R.playing?.take === t;
            return h('div', { class: 'lrow take' + (playing ? ' selected' : '') },
              keyed(btn(playing ? 'Stop' : 'Play', () => { if (playing) { stopPlayback(); draw(); } else play([t], draw); }, { icon: playing ? 'stop' : 'play', iconOnly: true, class: 'ghost sm' }), 'play-' + t.id),
              h('div', { class: 'grow' }, h('div', {}, t.name), h('div', { class: 'small muted' }, label(t) + (t.note ? ' · ' + t.note : ''))),
              h('button', { type: 'button', 'data-fk': 'star-' + t.id, class: 'btn ghost sm star' + (t.best ? ' on' : ''), 'aria-label': t.best ? 'Unmark best take' : 'Mark as best take', 'aria-pressed': String(!!t.best), title: 'Best take', onclick: async () => { await toggleBest(sc, t); draw(); } }, t.best ? '★' : '☆'),
              keyed(btn('More', e => menu(e.currentTarget, [
                { label: 'Rename…', icon: 'pen', fn: async () => { const v = await promptDlg('Take name', { value: t.name }); if (v) { t.name = v; await saveScore(sc); draw(); } } },
                { label: t.note ? 'Edit Note…' : 'Add Note…', icon: 'text', fn: async () => { const v = await promptDlg('Note on this take', { value: t.note || '', placeholder: 'e.g. rushed bar 12; good tone' }); if (v != null) { t.note = v; await saveScore(sc); draw(); } } },
                { label: 'Delete Take', icon: 'trash', danger: true, fn: async () => { if (await confirmDlg(`Delete “${t.name}”?`, { ok: 'Delete', danger: true })) { if (R.playing?.take === t) stopPlayback(); await deleteTake(sc, t); draw(); } } },
              ]), { icon: 'more', iconOnly: true, class: 'ghost sm' }), 'more-' + t.id));
          })));
      }));
    if (fk) body.querySelector(`[data-fk="${fk}"]`)?.focus({ preventScroll: true });
  };
  // Opened from a menu or the keyboard: start in the panel, not on the page behind it
  const from = document.activeElement;
  draw();
  if (!from || from === document.body || from.closest('.popmenu, #viewer')) body.querySelector('[data-fk="pick"]')?.focus({ preventScroll: true });
}
const keyed = (el, k) => { el.dataset.fk = k; return el; };
