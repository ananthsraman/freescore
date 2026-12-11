// Practice Spots: mark the hard passages, then practice them deliberately.
//  • Draw a box around a passage → it becomes a "spot" with its own tempo.
//  • Log clean ✓ / missed ✗ repetitions; 3 clean in a row suggests the next tempo on the ladder.
//  • Reach the goal tempo with 5 clean in a row → mastered.
//  • "Random spot" jumps to an unmastered spot anywhere in the library (interleaved practice
//    beats block repetition for long-term retention).
import { state, saveScore, uid, db, putFile, getFileBlob } from './db.js';
import { h, icon, btn, toast, promptDlg, confirmDlg, fmtAgo, sheet } from './util.js';

const STREAK_TO_BUMP = 3, STREAK_TO_MASTER = 5;

export function allSpots() {
  const out = [];
  for (const s of state.scores.values()) if (!s.deletedAt) for (const sp of s.spots || []) out.push({ score: s, spot: sp });
  return out;
}
const streakOf = sp => { let n = 0; for (let i = (sp.reps || []).length - 1; i >= 0 && sp.reps[i].ok && sp.reps[i].bpm >= sp.bpm; i--) n++; return n; };
const pageNum = (sc, sp) => sc.pages.findIndex(p => p.uid === sp.uid);

// ----- overlays inside a page slot (called by the viewer) -----
export function drawSpots(slot, sc, e, crop) {
  if (!sc.spots?.length || state.settings.hideSpots) return;
  for (const sp of sc.spots) {
    if (sp.uid !== e.uid) continue;
    const st = { left: ((sp.x - crop.x) / crop.w * 100) + '%', top: ((sp.y - crop.y) / crop.h * 100) + '%', width: (sp.w / crop.w * 100) + '%', height: (sp.h / crop.h * 100) + '%' };
    const n = streakOf(sp);
    const chip = h('div', { class: 'spot-chip' + (sp.mastered ? ' done' : '') }, sp.mastered ? '✓ ' : '◎ ', sp.title, sp.bpm ? ` · ${sp.bpm}` : '',
      h('span', { class: 'dots' }, Array.from({ length: STREAK_TO_MASTER }, (_, i) => h('i', { class: i < n ? 'on' : '' }))));
    chip.addEventListener('pointerdown', ev => ev.stopPropagation());
    chip.addEventListener('click', ev => { ev.stopPropagation(); openSpot(sc, sp); });
    slot.append(h('div', { class: 'spot-box link-dot-host' + (sp.mastered ? ' done' : ''), style: st }, chip));
  }
}

// ----- create: drag a rectangle on the current page -----
export async function markSpot() {
  const { V, refreshViewer } = await import('./viewer.js');
  if (!V.open) return;
  const { cropFor } = await import('./pdf.js');
  toast('Drag a box around the passage', 2500);
  const shade = h('div', { class: 'spot-shade' });
  const rect = h('div', { class: 'sel-rect' });
  shade.append(rect, h('div', { class: 'spot-shade-hint' }, 'Drag a box around the passage · ', h('button', { class: 'btn sm', onclick: () => shade.remove() }, 'Cancel')));
  document.body.append(shade);
  let a = null;
  shade.addEventListener('pointerdown', ev => { if (ev.target.closest('button')) return; a = { x: ev.clientX, y: ev.clientY }; shade.setPointerCapture(ev.pointerId); });
  shade.addEventListener('pointermove', ev => { if (!a) return; Object.assign(rect.style, { left: Math.min(a.x, ev.clientX) + 'px', top: Math.min(a.y, ev.clientY) + 'px', width: Math.abs(ev.clientX - a.x) + 'px', height: Math.abs(ev.clientY - a.y) + 'px', display: 'block' }); });
  shade.addEventListener('pointerup', async ev => {
    if (!a) return;
    const b = { x: ev.clientX, y: ev.clientY }; const r0 = a; a = null;
    if (Math.abs(b.x - r0.x) < 20 || Math.abs(b.y - r0.y) < 15) { rect.style.display = 'none'; return; }
    // which page slot holds the box center?
    const cx = (r0.x + b.x) / 2, cy = (r0.y + b.y) / 2;
    const slot = [...document.querySelectorAll('#viewer .pageslot')].find(s => { const r = s.getBoundingClientRect(); return cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom; });
    shade.remove();
    if (!slot) return toast('Draw the box on the music');
    const sr = slot.getBoundingClientRect(), e = slot._entry, c = cropFor(V.score, e);
    const nx = v => c.x + (v - sr.left) / sr.width * c.w, ny = v => c.y + (v - sr.top) / sr.height * c.h;
    const x1 = nx(Math.min(r0.x, b.x)), x2 = nx(Math.max(r0.x, b.x)), y1 = ny(Math.min(r0.y, b.y)), y2 = ny(Math.max(r0.y, b.y));
    const n = (V.score.spots || []).length + 1;
    const res = await spotDialog('Spot ' + n, Math.round((V.score.bpm || 100) * 0.6), V.score.bpm || 100);
    if (!res) return;
    const { title, bpm, goal } = res;
    const sp = { id: uid('sp_'), uid: e.uid, x: x1, y: y1, w: x2 - x1, h: y2 - y1, title, bpm, start: bpm, goal: Math.max(goal, bpm), step: Math.max(2, Math.round((goal - bpm) / 8)), reps: [], createdAt: Date.now() };
    V.score.spots = [...(V.score.spots || []), sp];
    await saveScore(V.score);
    refreshViewer();
    openSpot(V.score, sp);
  });
}

function spotDialog(name, start, goal) {
  return new Promise(res => {
    let done = false;
    const t = h('input', { value: name, autocapitalize: 'sentences' });
    const a = h('input', { type: 'number', value: start, min: 20, max: 400, inputmode: 'numeric' });
    const g = h('input', { type: 'number', value: goal, min: 20, max: 400, inputmode: 'numeric' });
    const ok = () => { done = true; sh.close(); res({ title: t.value.trim() || name, bpm: +a.value || start, goal: Math.max(+g.value || goal, +a.value || start) }); };
    const sh = sheet('New Practice Spot', h('div', { class: 'dlg' },
      h('label', { class: 'field' }, 'What is it?', t),
      h('div', { class: 'chips' }, ['Shift', 'Run', 'Opening', 'Cadenza', 'Coda', 'Leap', 'Double stops', 'Fast passage', 'Intonation', 'Rhythm'].map(x => h('button', { class: 'chip', type: 'button', onclick: () => { t.value = x; } }, x))),
      h('div', { class: 'row gap' }, h('label', { class: 'field grow' }, 'Start tempo — slow enough to play it perfectly', a), h('label', { class: 'field grow' }, 'Goal tempo', g)),
      h('div', { class: 'row gap end' }, btn('Cancel', () => sh.close()), btn('Create Spot', ok, { class: 'primary' }))),
      { size: 'small', onClose: () => { if (!done) res(null); } });
    t.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
    setTimeout(() => { t.focus(); t.select(); }, 50);
  });
}

// ----- the spot coach panel -----
// ---------- Takes: record yourself inside a spot, then compare the latest take with an earlier one ----------
// Takes stay on this device with the spot (and go into backups and syncs). Nothing records unless you tap Record.
const TK = { rec: null, stream: null, chunks: [], start: 0, player: null, playing: null };
const takeLabel = t => `${t.bpm} BPM · ${fmtAgo(t.at)}`;
export async function saveTake(sc, sp, blob, dur) {
  const fileId = await putFile(blob, `${sp.title} — take`);
  const t = { id: uid('tk'), fileId, at: Date.now(), bpm: sp.bpm, dur: Math.round(dur * 10) / 10 };
  sp.takes = [...(sp.takes || []), t]; await saveScore(sc); return t;
}
export async function deleteTake(sc, sp, t) { sp.takes = (sp.takes || []).filter(x => x.id !== t.id); await db.del('files', t.fileId); await saveScore(sc); }
// What "Compare" plays: the latest take, then the chosen earlier one (the first take if none is chosen).
export function compareQueue(sp, earlierId) {
  const ts = sp.takes || []; if (ts.length < 2) return ts.slice(-1);
  const latest = ts[ts.length - 1];
  return [latest, ts.find(t => t.id === earlierId && t.id !== latest.id) || ts[0]];
}
async function startTake() {
  const T = await import('./tools.js'); T.setAudioSession('play-and-record');
  TK.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
  TK.rec = new MediaRecorder(TK.stream, mime ? { mimeType: mime } : undefined);
  TK.chunks = []; TK.rec.ondataavailable = e => e.data.size && TK.chunks.push(e.data);
  TK.rec.start(500); TK.start = Date.now();
}
async function stopTake() {
  const rec = TK.rec; TK.rec = null;
  await new Promise(r => { rec.onstop = r; rec.stop(); });
  TK.stream.getTracks().forEach(t => t.stop()); TK.stream = null;
  (await import('./tools.js')).setAudioSession('playback');
  return { blob: new Blob(TK.chunks, { type: rec.mimeType || 'audio/mp4' }), dur: (Date.now() - TK.start) / 1000 };
}
function stopPlayback() { if (TK.player) { TK.player.pause(); URL.revokeObjectURL(TK.player.src); } TK.player = null; TK.playing = null; }
async function playTakes(list, onChange) {
  stopPlayback(); const run = {}; TK.playing = run;
  for (const t of list) {
    if (TK.playing !== run) return;
    const blob = await getFileBlob(t.fileId); if (!blob) continue;
    const a = new Audio(URL.createObjectURL(blob)); TK.player = a; run.take = t; onChange();
    await new Promise(r => { a.onended = a.onerror = r; a.play().catch(r); });
    URL.revokeObjectURL(a.src);
  }
  if (TK.playing === run) { TK.player = null; TK.playing = null; onChange(); }
}

export async function openSpot(sc, sp) {
  const T = await import('./tools.js');
  T.closePanel('spot');
  const body = h('div', { class: 'spot-panel' });
  const p = T.floatingPanel('spot', 'Practice Spot', body, { width: 330 });
  const save = () => saveScore(sc);
  let earlierId = null, recTimer = 0;
  const takesRow = () => {
    const ts = sp.takes || [], latest = ts[ts.length - 1];
    const recBtn = btn(TK.rec ? `■ Stop · ${Math.round((Date.now() - TK.start) / 1000)}s` : '● Record take', async () => {
      if (TK.rec) { clearInterval(recTimer); const { blob, dur } = await stopTake(); if (dur >= 0.5) await saveTake(sc, sp, blob, dur); draw(); return; }
      stopPlayback();
      try { await startTake(); } catch { return toast('Microphone permission is needed to record a take'); }
      recTimer = setInterval(() => { if (!TK.rec || !body.isConnected) return clearInterval(recTimer); draw(); }, 1000); draw();
    }, { class: 'sm' + (TK.rec ? ' danger' : ''), title: 'Record yourself playing this spot' });
    const playing = TK.playing?.take;
    return h('div', { class: 'spot-takes' },
      h('div', { class: 'row gap wrap' }, recBtn,
        latest ? btn(playing && TK.playing ? '■ Stop' : '▶ Latest', () => { if (TK.playing) { stopPlayback(); draw(); } else playTakes([latest], draw); }, { class: 'sm' }) : null,
        ts.length > 1 ? btn('⇄ Compare', () => playTakes(compareQueue(sp, earlierId), draw), { class: 'sm', title: 'Play the latest take, then the earlier one' }) : null),
      ts.length > 1 ? h('label', { class: 'row gap small muted' }, 'Compare with',
        h('select', { class: 'grow', onchange: e => { earlierId = e.target.value; } }, ts.slice(0, -1).map(t => h('option', { value: t.id, selected: t.id === (earlierId || ts[0].id) }, takeLabel(t))))) : null,
      h('div', { class: 'tiny muted' }, playing ? `Playing ${playing === latest ? 'latest' : 'earlier'} take (${takeLabel(playing)})` : ts.length ? `${ts.length} take${ts.length > 1 ? 's' : ''} · latest ${takeLabel(latest)}` : 'Takes stay on this device with the spot'));
  };
  const draw = () => {
    if (!body.isConnected && body.childElementCount) { stopPlayback(); return; }
    const n = streakOf(sp);
    const today = (sp.reps || []).filter(r => r.at > Date.now() - 864e5);
    const pct = sp.goal > sp.start ? Math.min(1, (sp.bpm - sp.start) / (sp.goal - sp.start)) : 1;
    body.replaceChildren(
      h('div', { class: 'row gap' }, h('b', { class: 'grow', style: { fontSize: '17px' } }, sp.title), sp.mastered ? h('span', { class: 'chip on' }, 'Mastered') : null),
      h('div', { class: 'small muted' }, `${sc.title} · p.${pageNum(sc, sp) + 1 + (sc.pageOffset || 0)} · last practiced ${fmtAgo(sp.lastAt)}`),
      h('div', { class: 'spot-tempo' },
        btn('−', () => { sp.bpm = Math.max(20, sp.bpm - sp.step); save(); sync(); draw(); }, { class: 'sm' }),
        h('div', { class: 'grow', style: { textAlign: 'center' } }, h('div', { class: 'big' }, String(sp.bpm)), h('div', { class: 'tiny muted' }, `goal ${sp.goal} BPM`)),
        btn('+', () => { sp.bpm = Math.min(400, sp.bpm + sp.step); save(); sync(); draw(); }, { class: 'sm' })),
      h('div', { class: 'ladder' }, h('i', { style: { width: (pct * 100) + '%' } })),
      h('div', { class: 'row gap', style: { justifyContent: 'center', margin: '6px 0' } }, Array.from({ length: STREAK_TO_MASTER }, (_, i) => h('span', { class: 'streak' + (i < n ? ' on' : '') }))),
      h('div', { class: 'row gap' },
        btn('✗ Missed', () => rep(false), { class: 'grow danger-soft' }),
        btn('✓ Clean', () => rep(true), { class: 'grow primary' })),
      takesRow(),
      h('div', { class: 'small muted', style: { textAlign: 'center', marginTop: '6px' } }, n >= STREAK_TO_BUMP && sp.bpm < sp.goal ? `${n} clean in a row · next step: ${Math.min(sp.goal, sp.bpm + sp.step)} BPM` : `Today: ${today.filter(r => r.ok).length} clean of ${today.length}`),
      h('div', { class: 'row gap wrap', style: { marginTop: '10px' } },
        btn('Metronome', () => { T.metronomeCommand('start', sp.bpm); }, { icon: 'metronome', class: 'sm' }),
        btn('Go to spot', () => goToSpot(sc, sp, false), { icon: 'eye', class: 'sm' }),
        btn('Random spot', () => randomSpot(), { icon: 'zap', class: 'sm' }),
        btn('More', async e => (await import('./util.js')).menu(e.currentTarget, [
          { label: 'Rename', icon: 'text', fn: async () => { const t = await promptDlg('Spot name', { value: sp.title }); if (t) { sp.title = t; await save(); redraw(); } } },
          { label: 'Set goal tempo', icon: 'target', fn: async () => { const g = +(await promptDlg('Goal tempo (BPM)', { value: String(sp.goal) })); if (g) { sp.goal = g; await save(); draw(); } } },
          { label: 'Tempo step', icon: 'up', fn: async () => { const g = +(await promptDlg('BPM added per step', { value: String(sp.step) })); if (g) { sp.step = g; await save(); draw(); } } },
          { label: sp.mastered ? 'Practice again' : 'Mark mastered', icon: 'check', fn: async () => { sp.mastered = !sp.mastered; await save(); redraw(); } },
          ...(sp.takes || []).length ? [{ label: 'Delete a take…', icon: 'mic', fn: e2 => (import('./util.js')).then(u => u.menu(null, sp.takes.map(t => ({ label: takeLabel(t), icon: 'trash', danger: true, fn: async () => { await deleteTake(sc, sp, t); draw(); } })), { title: 'Delete which take?' })) }] : [],
          { label: 'Reset history', icon: 'rotate', fn: async () => { sp.reps = []; sp.bpm = sp.start; sp.mastered = false; await save(); redraw(); } },
          { label: 'Delete spot', icon: 'trash', danger: true, fn: async () => { if (await confirmDlg(`Delete “${sp.title}”?`, { danger: true, ok: 'Delete' })) { sc.spots = sc.spots.filter(x => x !== sp); await save(); p.close(); redraw(); } } },
        ]), { icon: 'more', class: 'sm ghost' })));
  };
  const sync = () => T.metronomeCommand('set', sp.bpm);
  const redraw = () => { draw(); import('./viewer.js').then(v => v.V.open && v.refreshViewer()); };
  const rep = async ok => {
    sp.reps = [...(sp.reps || []), { at: Date.now(), ok, bpm: sp.bpm }].slice(-300);
    sp.lastAt = Date.now();
    const n = streakOf(sp);
    if (ok && n >= STREAK_TO_MASTER && sp.bpm >= sp.goal && !sp.mastered) { sp.mastered = true; toast(`“${sp.title}” reached its goal at ${sp.bpm} BPM`, 4000); }
    else if (ok && n === STREAK_TO_BUMP && sp.bpm < sp.goal) toast(`Three clean in a row · next step: ${Math.min(sp.goal, sp.bpm + sp.step)} BPM`, 3000);
    if (!ok && sp.reps.slice(-3).every(r => !r.ok) && sp.reps.length >= 3) toast(`Three misses in a row at ${sp.bpm} BPM`, 3000);
    await save(); redraw();
  };
  draw();
}

async function goToSpot(sc, sp, openPanel = true) {
  const v = await import('./viewer.js');
  const idx = pageNum(sc, sp); if (idx < 0) return toast('That page no longer exists');
  if (!v.V.open || v.V.score.id !== sc.id) await v.openScore(sc.id, { page: idx });
  else await v.goPage(idx);
  setTimeout(() => { const el = [...document.querySelectorAll('.spot-chip')].find(c => c.textContent.includes(sp.title)); el?.closest('.spot-box')?.classList.add('flash'); }, 500);
  if (openPanel) openSpot(sc, sp);
}

// Interleaved practice: pick an unmastered spot, weighted towards ones not practiced recently.
export async function randomSpot() {
  const list = allSpots().filter(x => !x.spot.mastered);
  if (!list.length) return toast(allSpots().length ? 'Every spot has reached its goal.' : 'No practice spots yet — open a score › Tools › Mark Practice Spot');
  const now = Date.now();
  const w = list.map(x => 1 + Math.min(14, (now - (x.spot.lastAt || 0)) / 864e5));
  let r = Math.random() * w.reduce((a, b) => a + b, 0), i = 0;
  while (r > w[i]) r -= w[i++];
  const pick = list[Math.min(i, list.length - 1)];
  await goToSpot(pick.score, pick.spot, true);
  import('./tools.js').then(T => T.metronomeCommand('set', pick.spot.bpm));
}

// Dashboard section
export function spotsSection() {
  const list = allSpots();
  if (!list.length) return h('p', { class: 'small muted' }, 'Practice Spots: open a score, then Tools › Mark Practice Spot to box a hard passage. Log clean repetitions, climb the tempo ladder, and use Random Spot for interleaved practice.');
  const open = list.filter(x => !x.spot.mastered).sort((a, b) => (a.spot.lastAt || 0) - (b.spot.lastAt || 0));
  const done = list.length - open.length;
  return h('div', {},
    h('div', { class: 'row gap', style: { marginBottom: '8px' } }, h('span', { class: 'grow small muted' }, `${open.length} in progress · ${done} mastered`), btn('Random Spot', () => randomSpot(), { icon: 'zap', class: 'sm primary' })),
    h('div', { class: 'list' }, open.slice(0, 12).map(({ score, spot }) => {
      const pct = spot.goal > spot.start ? Math.round(Math.min(1, (spot.bpm - spot.start) / (spot.goal - spot.start)) * 100) : 100;
      return h('div', { class: 'lrow', onclick: () => goToSpot(score, spot, true) }, icon('target', 18),
        h('div', { class: 'grow' }, h('div', { class: 'ttl' }, spot.title), h('div', { class: 'sub' }, `${score.title} · ${spot.bpm}/${spot.goal} BPM · ${fmtAgo(spot.lastAt)}`)),
        h('div', { class: 'ladder', style: { width: '80px' } }, h('i', { style: { width: pct + '%' } })));
    })));
}
